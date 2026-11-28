import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { Device, DeviceStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppEvents } from '../events/app-events';
import { AuthUser } from '../common/current-user.decorator';
import { DeviceQueue } from './device-queue';
import { CreateDeviceDto, UpdateDeviceDto } from './dto';
import { DeviceTarget, ZKTECO_CLIENT, ZktecoClient } from './zkteco/zkteco-client';
import { errMessage } from './zkteco/node-zklib.client';

export interface DeviceActionResult {
  success: boolean;
  message: string;
  records?: number;
  data?: unknown;
}

interface Actor {
  user?: AuthUser;
  ip?: string;
  automatic?: boolean;
}

const minutes = (name: string, fallback: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v >= 0 ? v : fallback;
};

/**
 * Device module business logic. A device failure is always caught here and
 * returned as { success: false, message }, recorded in the device log and
 * reflected in the device status; it never breaks the rest of the API.
 */
@Injectable()
export class DevicesService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(DevicesService.name);
  private readonly queue = new DeviceQueue();
  private timers: NodeJS.Timeout[] = [];

  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    @Inject(ZKTECO_CLIENT) private client: ZktecoClient,
    private events: AppEvents,
  ) {}

  // ---------------------------------------------------------------- scheduler

  settings() {
    return {
      mode: this.client.mode,
      autoSyncMinutes: minutes('DEVICE_AUTO_SYNC_MINUTES', 15),
      heartbeatSeconds: minutes('DEVICE_HEARTBEAT_SECONDS', 60),
    };
  }

  onApplicationBootstrap() {
    if (process.env.DEVICE_SCHEDULER === 'off') return;
    const { autoSyncMinutes, heartbeatSeconds, mode } = this.settings();
    if (heartbeatSeconds > 0) {
      const t = setInterval(() => this.heartbeatAll(), heartbeatSeconds * 1000);
      t.unref();
      this.timers.push(t);
    }
    if (autoSyncMinutes > 0) {
      const t = setInterval(() => this.autoSyncAll(), autoSyncMinutes * 60_000);
      t.unref();
      this.timers.push(t);
    }
    this.logger.log(
      `Device driver: ${mode}. Heartbeat every ${heartbeatSeconds || 'off'} s, automatic pull every ${autoSyncMinutes || 'off'} min.`,
    );
  }

  onModuleDestroy() {
    this.timers.forEach(clearInterval);
  }

  private async activeDevices() {
    try {
      return await this.prisma.device.findMany({ where: { isActive: true } });
    } catch (e) {
      this.logger.error(`Could not load devices: ${errMessage(e)}`);
      return [];
    }
  }

  async heartbeatAll() {
    for (const d of await this.activeDevices()) {
      if (this.queue.isBusy(d.id)) continue; // a command is talking to it right now
      this.queue
        .run(d.id, () => this.client.getInfo(this.target(d)))
        .then(() => this.markOnline(d.id))
        .catch((e) => this.markOffline(d.id, e));
    }
  }

  async autoSyncAll() {
    for (const d of await this.activeDevices()) {
      this.syncPunches(d.id, { automatic: true }).catch((e) =>
        this.logger.error(`Automatic pull from device ${d.id} failed: ${errMessage(e)}`),
      );
    }
  }

  // --------------------------------------------------------------------- CRUD

  list() {
    return this.prisma.device.findMany({ orderBy: { name: 'asc' } });
  }

  async get(id: number) {
    const d = await this.prisma.device.findUnique({ where: { id } });
    if (!d) throw new NotFoundException('Device not found');
    return d;
  }

  async create(dto: CreateDeviceDto, actor: Actor) {
    try {
      const d = await this.prisma.device.create({
        data: { name: dto.name, ipAddress: dto.ipAddress, port: dto.port ?? 4370, location: dto.location || null, isActive: dto.isActive ?? true },
      });
      await this.audit.log({ userId: actor.user?.id, action: 'DEVICE_CREATED', entity: 'Device', details: { id: d.id, name: d.name, ipAddress: d.ipAddress, port: d.port }, ip: actor.ip });
      return d;
    } catch (e) {
      throw this.mapUnique(e);
    }
  }

  async update(id: number, dto: UpdateDeviceDto, actor: Actor) {
    const before = await this.get(id);
    try {
      const d = await this.prisma.device.update({
        where: { id },
        data: {
          name: dto.name,
          ipAddress: dto.ipAddress,
          port: dto.port,
          location: dto.location === undefined ? undefined : dto.location || null,
          isActive: dto.isActive,
          // a new address means the old status no longer applies
          ...((dto.ipAddress && dto.ipAddress !== before.ipAddress) || (dto.port && dto.port !== before.port)
            ? { status: DeviceStatus.UNKNOWN, lastError: null }
            : {}),
        },
      });
      const changes: Record<string, { from: unknown; to: unknown }> = {};
      for (const k of ['name', 'ipAddress', 'port', 'location', 'isActive'] as const) {
        if (before[k] !== d[k]) changes[k] = { from: before[k], to: d[k] };
      }
      await this.audit.log({ userId: actor.user?.id, action: 'DEVICE_UPDATED', entity: 'Device', details: { id, changes } as Prisma.InputJsonValue, ip: actor.ip });
      return d;
    } catch (e) {
      throw this.mapUnique(e);
    }
  }

  async remove(id: number, actor: Actor) {
    const d = await this.get(id);
    await this.prisma.device.delete({ where: { id } });
    await this.audit.log({ userId: actor.user?.id, action: 'DEVICE_DELETED', entity: 'Device', details: { id, name: d.name, ipAddress: d.ipAddress, port: d.port }, ip: actor.ip });
    return { success: true, message: `Device "${d.name}" removed. Punches already pulled from it are kept.` };
  }

  private mapUnique(e: unknown) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return new ConflictException('A device with this IP address and port already exists');
    }
    return e;
  }

  // ------------------------------------------------------------ device actions

  private target(d: Device): DeviceTarget {
    return { ip: d.ipAddress, port: d.port };
  }

  private async markOnline(id: number, extra: Prisma.DeviceUpdateInput = {}) {
    await this.prisma.device
      .update({ where: { id }, data: { status: DeviceStatus.ONLINE, lastSeenAt: new Date(), lastError: null, ...extra } })
      .catch(() => undefined);
  }

  private async markOffline(id: number, e: unknown) {
    await this.prisma.device
      .update({ where: { id }, data: { status: DeviceStatus.OFFLINE, lastError: errMessage(e).slice(0, 500) } })
      .catch(() => undefined);
  }

  /**
   * Runs one device command through the queue, updates status and writes the
   * device log (sync history / activity) and, for manual actions, the audit log.
   */
  private async perform(
    deviceId: number,
    action: string,
    actor: Actor,
    job: (d: Device) => Promise<{ message: string; records?: number; data?: unknown; update?: Prisma.DeviceUpdateInput }>,
    opts: { record?: boolean } = {},
  ): Promise<DeviceActionResult> {
    const device = await this.get(deviceId);
    let result: DeviceActionResult;
    try {
      const r = await this.queue.run(deviceId, () => job(device));
      await this.markOnline(deviceId, r.update);
      result = { success: true, message: r.message, records: r.records, data: r.data };
    } catch (e) {
      await this.markOffline(deviceId, e);
      result = { success: false, message: errMessage(e) };
    }
    if (opts.record === false) return result; // plain reads are not logged
    await this.prisma.deviceLog
      .create({
        data: {
          deviceId,
          action,
          success: result.success,
          message: result.message.slice(0, 1000),
          records: result.records,
          automatic: !!actor.automatic,
          triggeredById: actor.user?.id,
        },
      })
      .catch((e) => this.logger.error(`Could not write device log: ${errMessage(e)}`));
    if (!actor.automatic) {
      await this.audit.log({
        userId: actor.user?.id,
        action: `DEVICE_${action}`,
        entity: 'Device',
        details: { id: deviceId, success: result.success, message: result.message, records: result.records ?? null },
        ip: actor.ip,
      });
    }
    return result;
  }

  testConnection(id: number, actor: Actor) {
    return this.perform(id, 'TEST_CONNECTION', actor, async (d) => {
      const info = await this.client.getInfo(this.target(d));
      return {
        message: `Connected to ${d.ipAddress}:${d.port}`,
        data: info,
        update: {
          serialNumber: info.serialNumber ?? undefined,
          deviceModel: info.deviceModel ?? undefined,
          firmware: info.firmware ?? undefined,
          userCount: info.userCount ?? undefined,
          logCount: info.logCount ?? undefined,
        },
      };
    });
  }

  syncTime(id: number, actor: Actor) {
    return this.perform(id, 'SYNC_TIME', actor, async (d) => {
      const now = new Date();
      await this.client.setTime(this.target(d), now);
      return { message: `Device clock set to server time ${now.toLocaleString()}` };
    });
  }

  restart(id: number, actor: Actor) {
    return this.perform(id, 'RESTART', actor, async (d) => {
      await this.client.restart(this.target(d));
      return { message: 'Restart command sent. The device will be offline for about a minute.' };
    });
  }

  /** Sync from Device: pull punch logs. Re-syncing never stores a punch twice. */
  syncPunches(id: number, actor: Actor) {
    return this.perform(id, 'SYNC_PUNCHES', actor, async (d) => {
      const punches = await this.client.getPunches(this.target(d));
      const ids = [...new Set(punches.map((p) => p.deviceUserId))];
      // device user ID -> person: the employee's Device User ID, else their Employee ID
      const byEmpId = new Map<string, number>();
      const users = await this.prisma.user.findMany({ where: { employeeId: { in: ids } }, select: { id: true, employeeId: true } });
      users.forEach((u) => byEmpId.set(u.employeeId!, u.id));
      const emps = await this.prisma.employee.findMany({ where: { deviceUserId: { in: ids } }, select: { userId: true, deviceUserId: true } });
      emps.forEach((e) => byEmpId.set(e.deviceUserId, e.userId));
      const rows = punches
        .filter((p) => p.deviceUserId && !Number.isNaN(p.punchTime.getTime()))
        .map((p) => ({ deviceId: d.id, deviceUserId: p.deviceUserId, userId: byEmpId.get(p.deviceUserId) ?? null, punchTime: p.punchTime }));
      let created = 0;
      for (let i = 0; i < rows.length; i += 1000) {
        const r = await this.prisma.devicePunch.createMany({ data: rows.slice(i, i + 1000), skipDuplicates: true });
        created += r.count;
      }
      // attendance re-processes the affected days in the background
      if (created) this.events.emit('punches.added', { punches: rows });
      const unknown = ids.filter((x) => !byEmpId.has(x)).length;
      return {
        message: `Read ${punches.length} punches from the device, ${created} new.` + (unknown ? ` ${unknown} device user ID(s) do not match any employee.` : ''),
        records: created,
        update: { lastSyncAt: new Date(), logCount: punches.length },
      };
    });
  }

  // -------------------------------------------------------------- device users

  /** Accounts that can be enrolled on a device (everyone with an Employee ID). */
  async enrollableUsers() {
    const rows = await this.prisma.employee.findMany({
      where: { status: 'ACTIVE', user: { isActive: true } },
      include: { user: { select: { id: true, name: true, employeeId: true, role: true } } },
      orderBy: { user: { employeeId: 'asc' } },
    });
    return rows.map((e) => ({ id: e.user.id, name: e.user.name, employeeId: e.user.employeeId, role: e.user.role, deviceUserId: e.deviceUserId }));
  }

  /** What the device stores for one person. uid (slot) is our user id. */
  private toDeviceUser(u: { id: number; name: string; employeeId: string | null; employee: { deviceUserId: string; rfidCard: string | null } | null }) {
    const card = Number(u.employee?.rfidCard ?? 0);
    return {
      uid: u.id,
      userId: u.employee?.deviceUserId ?? u.employeeId!,
      name: u.name,
      cardNo: Number.isSafeInteger(card) && card > 0 && card <= 0xffffffff ? card : 0,
    };
  }

  /**
   * Called by the Employees module: send a new or changed employee to every
   * active device (or remove a resigned one). Runs in the background; a
   * device failure is written to that device's log and never blocks the caller.
   */
  syncEmployeeToDevices(userId: number, remove = false) {
    void (async () => {
      const devices = await this.activeDevices();
      if (!devices.length) return;
      const u = await this.prisma.user.findUnique({ where: { id: userId }, include: { employee: true } });
      if (!u || (!u.employeeId && !u.employee)) return;
      const du = this.toDeviceUser(u);
      for (const d of devices) {
        await this.perform(d.id, remove ? 'DELETE_USER' : 'PUSH_USER', { automatic: true }, async (dev) => {
          if (remove) await this.client.deleteUser(this.target(dev), du.uid);
          else await this.client.setUser(this.target(dev), du);
          return { message: `${u.name} (${du.userId}) ${remove ? 'removed from' : 'sent to'} the device automatically.`, records: 1 };
        }).catch((e) => this.logger.error(`Automatic employee sync failed: ${errMessage(e)}`));
      }
    })().catch((e) => this.logger.error(`Automatic employee sync failed: ${errMessage(e)}`));
  }

  deviceUsers(id: number, actor: Actor) {
    return this.perform(
      id,
      'READ_USERS',
      actor,
      async (d) => {
        const list = await this.client.getUsers(this.target(d));
        return { message: `${list.length} user(s) on the device`, records: list.length, data: list, update: { userCount: list.length } };
      },
      { record: false },
    );
  }

  private async enrollable(userId: number) {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, include: { employee: true } });
    if (!u || !u.employeeId) throw new NotFoundException('Employee not found, or has no Employee ID');
    if (u.id > 65535) throw new ConflictException('Employee number is too large for the device');
    return u;
  }

  async pushUser(id: number, userId: number, actor: Actor) {
    const u = await this.enrollable(userId);
    return this.perform(id, 'PUSH_USER', actor, async (d) => {
      const du = this.toDeviceUser(u);
      await this.client.setUser(this.target(d), du);
      return { message: `${u.name} (device user ID ${du.userId}) sent to the device. Enroll the fingerprint or face on the terminal.`, records: 1 };
    });
  }

  pushAllUsers(id: number, actor: Actor) {
    return this.perform(id, 'PUSH_ALL_USERS', actor, async (d) => {
      const users = await this.prisma.user.findMany({
        where: { employeeId: { not: null }, isActive: true, id: { lte: 65535 }, OR: [{ employee: null }, { employee: { status: 'ACTIVE' } }] },
        include: { employee: true },
      });
      for (const u of users) {
        await this.client.setUser(this.target(d), this.toDeviceUser(u));
      }
      return { message: `${users.length} employee(s) sent to the device.`, records: users.length };
    });
  }

  async deleteUser(id: number, userId: number, actor: Actor) {
    const u = await this.enrollable(userId);
    return this.perform(id, 'DELETE_USER', actor, async (d) => {
      await this.client.deleteUser(this.target(d), u.id);
      return { message: `${u.name} (${u.employeeId}) removed from the device.`, records: 1 };
    });
  }

  async clearTemplates(id: number, userId: number, actor: Actor) {
    const u = await this.enrollable(userId);
    return this.perform(id, 'CLEAR_TEMPLATES', actor, async (d) => {
      await this.client.clearTemplates(this.target(d), u.id);
      return { message: `Fingerprint templates cleared for ${u.name} (${u.employeeId}).` };
    });
  }

  // ---------------------------------------------------------- history / punches

  logs(id: number, take = 50) {
    return this.prisma.deviceLog.findMany({
      where: { deviceId: id },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(take, 1), 200),
      include: { triggeredBy: { select: { id: true, name: true } } },
    });
  }

  punches(id: number, take = 50) {
    return this.prisma.devicePunch.findMany({
      where: { deviceId: id },
      orderBy: { punchTime: 'desc' },
      take: Math.min(Math.max(take, 1), 500),
      include: { user: { select: { id: true, name: true, employeeId: true } } },
    });
  }
}
