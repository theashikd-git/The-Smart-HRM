import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { Device, DeviceStatus, Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppEvents } from '../events/app-events';
import { AuthUser } from '../common/current-user.decorator';
import { initialLogin } from '../common/passwords';
import { DeviceQueue } from './device-queue';
import { CreateDeviceDto, UpdateDeviceDto } from './dto';
import { DeviceTarget, DeviceUserInput, ZKTECO_CLIENT, ZktecoClient, normalizeDeviceUserId } from './zkteco/zkteco-client';
import { DeviceError, errMessage } from './zkteco/zk-protocol';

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
      timeoutMs: Number(process.env.DEVICE_TIMEOUT_MS) || 10000,
      commKeySet: Number(process.env.DEVICE_COMM_KEY) > 0,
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
        .run(d.id, () => this.client.ping(this.target(d)))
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

  /** Connection failures mark the device offline; a refused command on a reachable device only records the error. */
  private async markOffline(id: number, e: unknown) {
    const offline = !(e instanceof DeviceError) || e.isConnection;
    await this.prisma.device
      .update({
        where: { id },
        data: offline
          ? { status: DeviceStatus.OFFLINE, lastError: errMessage(e).slice(0, 500) }
          : { status: DeviceStatus.ONLINE, lastSeenAt: new Date(), lastError: errMessage(e).slice(0, 500) },
      })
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
      const what = [info.deviceModel, info.serialNumber && `serial ${info.serialNumber}`].filter(Boolean).join(', ');
      const counts = [info.userCount != null && `${info.userCount} users`, info.logCount != null && `${info.logCount} punches stored`].filter(Boolean).join(', ');
      const drift = info.deviceTime ? Math.round((new Date(info.deviceTime).getTime() - Date.now()) / 60000) : 0;
      return {
        message:
          `Connected to ${d.ipAddress}:${d.port}` + (what ? ` (${what})` : '') + (counts ? `. ${counts}.` : '.') +
          (Math.abs(drift) >= 2 ? ` The device clock is ${Math.abs(drift)} min ${drift > 0 ? 'ahead' : 'behind'}; use Sync time.` : '') +
          (this.client.mode === 'mock' ? ' (TEST terminal, mock mode)' : ''),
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

  /**
   * Device user ID -> HRM user id. The employee's Device User ID wins, then the
   * Employee ID. Leading zeros are ignored, so "1" on the device matches "001".
   */
  private async userIdMap() {
    const map = new Map<string, number>();
    const users = await this.prisma.user.findMany({ where: { employeeId: { not: null } }, select: { id: true, employeeId: true } });
    users.forEach((u) => map.set(normalizeDeviceUserId(u.employeeId), u.id));
    const emps = await this.prisma.employee.findMany({ select: { userId: true, deviceUserId: true } });
    emps.forEach((e) => e.deviceUserId && map.set(normalizeDeviceUserId(e.deviceUserId), e.userId));
    return map;
  }

  /** Sync from Device: pull punch logs. Re-syncing never stores a punch twice. */
  syncPunches(id: number, actor: Actor) {
    return this.perform(id, 'SYNC_PUNCHES', actor, async (d) => {
      const punches = await this.client.getPunches(this.target(d));
      const map = await this.userIdMap();
      const source = this.client.mode === 'mock' ? 'MOCK' : 'DEVICE';
      const seen = new Set<string>();
      const rows: { deviceId: number; deviceUserId: string; userId: number | null; punchTime: Date; source: string }[] = [];
      for (const p of punches) {
        const deviceUserId = String(p.deviceUserId ?? '').trim();
        if (!deviceUserId || Number.isNaN(p.punchTime.getTime())) continue;
        const key = `${deviceUserId}|${p.punchTime.getTime()}`;
        if (seen.has(key)) continue; // the same punch twice in one read
        seen.add(key);
        rows.push({ deviceId: d.id, deviceUserId, userId: map.get(normalizeDeviceUserId(deviceUserId)) ?? null, punchTime: p.punchTime, source });
      }
      let created = 0;
      for (let i = 0; i < rows.length; i += 1000) {
        const r = await this.prisma.devicePunch.createMany({ data: rows.slice(i, i + 1000), skipDuplicates: true });
        created += r.count;
      }
      // punches stored earlier for a device user ID that now matches an employee get linked
      const relinked: { userId: number; punchTime: Date }[] = [];
      const orphanIds = await this.prisma.devicePunch.findMany({ where: { deviceId: d.id, userId: null }, distinct: ['deviceUserId'], select: { deviceUserId: true } });
      for (const o of orphanIds) {
        const userId = map.get(normalizeDeviceUserId(o.deviceUserId));
        if (!userId) continue;
        const items = await this.prisma.devicePunch.findMany({ where: { deviceId: d.id, userId: null, deviceUserId: o.deviceUserId }, select: { punchTime: true } });
        await this.prisma.devicePunch.updateMany({ where: { deviceId: d.id, userId: null, deviceUserId: o.deviceUserId }, data: { userId } });
        items.forEach((x) => relinked.push({ userId, punchTime: x.punchTime }));
      }
      // attendance re-processes the affected days in the background
      if (created || relinked.length) this.events.emit('punches.added', { punches: [...rows, ...relinked] });
      const unknownIds = [...new Set(rows.filter((r) => r.userId === null).map((r) => r.deviceUserId))];
      const times = rows.map((r) => r.punchTime.getTime());
      const range = times.length ? ` Punches on the device run from ${new Date(Math.min(...times)).toLocaleDateString()} to ${new Date(Math.max(...times)).toLocaleDateString()}.` : '';
      return {
        message:
          `Read ${rows.length} punches from the device, ${created} new.` + range +
          (relinked.length ? ` ${relinked.length} earlier punch(es) are now linked to employees.` : '') +
          (unknownIds.length ? ` Device user ID(s) with no matching employee: ${unknownIds.slice(0, 10).join(', ')}${unknownIds.length > 10 ? ` and ${unknownIds.length - 10} more` : ''}. Set these as the employee's Device User ID to link them.` : ''),
        records: created,
        data: { read: rows.length, created, relinked: relinked.length, unknownIds },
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

  /** What the device stores for one person. The driver picks the slot by User ID. */
  private toDeviceUser(u: { id: number; name: string; employeeId: string | null; employee: { deviceUserId: string; rfidCard: string | null } | null }): DeviceUserInput {
    const card = Number(u.employee?.rfidCard ?? 0);
    return {
      userId: u.employee?.deviceUserId || u.employeeId!,
      name: u.name,
      cardNo: Number.isSafeInteger(card) && card > 0 && card <= 0xffffffff ? card : 0,
    };
  }

  /**
   * Called by the Employees module: send a new or changed employee to every
   * active device (or remove a resigned one). Runs in the background; a
   * device failure is written to that device's log and never blocks the caller.
   */
  syncEmployeeToDevices(userId: number, remove = false, previousDeviceUserId?: string) {
    void (async () => {
      const devices = await this.activeDevices();
      if (!devices.length) return;
      const u = await this.prisma.user.findUnique({ where: { id: userId }, include: { employee: true } });
      if (!u || (!u.employeeId && !u.employee)) return;
      const du = { ...this.toDeviceUser(u), previousUserId: previousDeviceUserId };
      for (const d of devices) {
        await this.perform(d.id, remove ? 'DELETE_USER' : 'PUSH_USER', { automatic: true }, async (dev) => {
          if (remove) {
            const found = await this.client.deleteUser(this.target(dev), du.userId);
            return { message: found ? `${u.name} (${du.userId}) removed from the device automatically.` : `${u.name} (${du.userId}) was not on the device.`, records: found ? 1 : 0 };
          }
          const r = await this.client.upsertUsers(this.target(dev), [du]);
          return { message: `${u.name} (${du.userId}) ${r.created ? 'added to' : 'updated on'} the device automatically.`, records: 1 };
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

  /**
   * Import from Device: people stored on the terminal who have no employee in
   * HRM become employees with a login (Employee ID = device user ID, padded to
   * 3 digits; first password = that Employee ID, changed at first sign-in).
   * Nothing is written to the device, so fingerprints and faces stay as they
   * are. Earlier punches of the imported people are linked to them.
   */
  importUsers(id: number, actor: Actor, onlyIds?: string[]) {
    return this.perform(id, 'IMPORT_USERS', actor, async (d) => {
      const list = await this.client.getUsers(this.target(d));
      const map = await this.userIdMap();
      const wanted = onlyIds?.length ? new Set(onlyIds.map(normalizeDeviceUserId)) : null;
      const taken = new Set(
        (await this.prisma.user.findMany({ where: { employeeId: { not: null } }, select: { employeeId: true } })).map((u) => u.employeeId!),
      );
      const created: { userId: number; deviceUserId: string; employeeId: string; name: string }[] = [];
      const skipped: string[] = [];
      for (const du of list) {
        const raw = String(du.userId ?? '').trim();
        const key = normalizeDeviceUserId(raw);
        if (!raw || map.has(key) || (wanted && !wanted.has(key))) continue;
        if (!/^\d{1,9}$/.test(raw)) { skipped.push(raw); continue; } // Employee IDs are numbers only
        const employeeId = key.padStart(3, '0');
        if (taken.has(employeeId)) { skipped.push(raw); continue; }
        const first = await this.prisma.devicePunch.findFirst({ where: { deviceUserId: raw }, orderBy: { punchTime: 'asc' }, select: { punchTime: true } });
        const hired = new Date(`${(first?.punchTime ?? new Date()).toISOString().slice(0, 10)}T00:00:00.000Z`);
        const name = (du.name ?? '').trim().replace(/\s+/g, ' ').slice(0, 100) || `Device user ${raw}`;
        const login = await initialLogin(employeeId);
        try {
          const u = await this.prisma.$transaction(async (tx) => {
            const user = await tx.user.create({ data: { name, employeeId, role: Role.EMPLOYEE, ...login } });
            await tx.employee.create({ data: { userId: user.id, deviceUserId: raw, hiredDate: hired } });
            return user;
          });
          taken.add(employeeId);
          map.set(key, u.id);
          created.push({ userId: u.id, deviceUserId: raw, employeeId, name });
        } catch (e) {
          this.logger.warn(`Import of device user ${raw} skipped: ${errMessage(e)}`);
          skipped.push(raw);
        }
      }
      // link earlier punches of the imported people and let attendance re-process those days
      const relinked: { userId: number; punchTime: Date }[] = [];
      for (const c of created) {
        const items = await this.prisma.devicePunch.findMany({ where: { userId: null, deviceUserId: c.deviceUserId }, select: { punchTime: true } });
        await this.prisma.devicePunch.updateMany({ where: { userId: null, deviceUserId: c.deviceUserId }, data: { userId: c.userId } });
        items.forEach((x) => relinked.push({ userId: c.userId, punchTime: x.punchTime }));
      }
      if (relinked.length) this.events.emit('punches.added', { punches: relinked });
      if (created.length) {
        await this.audit.log({
          userId: actor.user?.id, action: 'EMPLOYEES_IMPORTED', entity: 'Employee', ip: actor.ip,
          details: { deviceId: d.id, count: created.length, employeeIds: created.map((c) => c.employeeId) },
        });
      }
      return {
        message:
          `${created.length} employee(s) imported from the device with a login (username and first password = Employee ID).` +
          (relinked.length ? ` ${relinked.length} earlier punch(es) linked.` : '') +
          (skipped.length ? ` Skipped ${skipped.length}: ${skipped.slice(0, 10).join(', ')}${skipped.length > 10 ? ' …' : ''} (not numbers only, or the Employee ID is taken).` : '') +
          (created.length ? ' Set their department and shift on the Employees page.' : ''),
        records: created.length,
        data: { created, skipped },
        update: { userCount: list.length },
      };
    });
  }

  private async enrollable(userId: number) {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, include: { employee: true } });
    if (!u || !u.employeeId) throw new NotFoundException('Employee not found, or has no Employee ID');
    return u;
  }

  async pushUser(id: number, userId: number, actor: Actor) {
    const u = await this.enrollable(userId);
    return this.perform(id, 'PUSH_USER', actor, async (d) => {
      const du = this.toDeviceUser(u);
      const r = await this.client.upsertUsers(this.target(d), [du]);
      return {
        message: r.created
          ? `${u.name} (device user ID ${du.userId}) added to the device. Enroll the fingerprint or face on the terminal.`
          : `${u.name} (device user ID ${du.userId}) updated on the device; existing fingerprints and face are kept.`,
        records: 1,
      };
    });
  }

  pushAllUsers(id: number, actor: Actor) {
    return this.perform(id, 'PUSH_ALL_USERS', actor, async (d) => {
      const users = await this.prisma.user.findMany({
        where: { employeeId: { not: null }, isActive: true, OR: [{ employee: null }, { employee: { status: 'ACTIVE' } }] },
        include: { employee: true },
      });
      const r = await this.client.upsertUsers(this.target(d), users.map((u) => this.toDeviceUser(u)));
      return { message: `${users.length} employee(s) sent to the device: ${r.created} added, ${r.updated} updated (existing fingerprints and faces kept).`, records: users.length };
    });
  }

  async deleteUser(id: number, userId: number, actor: Actor) {
    const u = await this.enrollable(userId);
    return this.perform(id, 'DELETE_USER', actor, async (d) => {
      const did = this.toDeviceUser(u).userId;
      const found = await this.client.deleteUser(this.target(d), did);
      return { message: found ? `${u.name} (device user ID ${did}) removed from the device.` : `${u.name} (device user ID ${did}) was not on the device.`, records: found ? 1 : 0 };
    });
  }

  async clearTemplates(id: number, userId: number, actor: Actor) {
    const u = await this.enrollable(userId);
    return this.perform(id, 'CLEAR_TEMPLATES', actor, async (d) => {
      await this.client.clearTemplates(this.target(d), this.toDeviceUser(u).userId);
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
