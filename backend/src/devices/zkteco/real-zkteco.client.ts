import { CMD, DeviceError, ZkSession, cstr, decodeZkTime, encodeZkTime } from './zk-protocol';
import {
  DeviceInfo,
  DevicePunchRecord,
  DeviceTarget,
  DeviceUserInput,
  DeviceUserRecord,
  UpsertResult,
  ZktecoClient,
  findDeviceUser,
  planUpserts,
} from './zkteco-client';

interface Sizes {
  userCount?: number;
  fingerCount?: number;
  logCount?: number;
  logCapacity?: number;
  faceCount?: number;
}

/** 72-byte user record (uFace / firmware 6.60 and most TCP terminals). */
export function packUser72(u: DeviceUserRecord): Buffer {
  const buf = Buffer.alloc(72);
  buf.writeUInt16LE(u.uid, 0);
  buf.writeUInt8(u.privilege === 14 ? 14 : 0, 2);
  buf.write((u.password ?? '').slice(0, 8), 3, 'latin1');
  buf.write(asciiName(u.name).slice(0, 23), 11, 'latin1');
  buf.writeUInt32LE((u.cardNo ?? 0) >>> 0, 35);
  buf.write('1', 40, 'latin1'); // group
  buf.write(u.userId.slice(0, 23), 48, 'latin1');
  return buf;
}

/** 28-byte user record used by older terminals (numeric user IDs only). */
export function packUser28(u: DeviceUserRecord): Buffer {
  const buf = Buffer.alloc(28);
  buf.writeUInt16LE(u.uid, 0);
  buf.writeUInt8(u.privilege === 14 ? 14 : 0, 2);
  buf.write((u.password ?? '').slice(0, 5), 3, 'latin1');
  buf.write(asciiName(u.name).slice(0, 8), 8, 'latin1');
  buf.writeUInt32LE((u.cardNo ?? 0) >>> 0, 16);
  buf.writeUInt8(1, 21); // group
  buf.writeUInt32LE(Number(u.userId) >>> 0, 24);
  return buf;
}

function asciiName(name: string) {
  return name.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').trim() || 'Employee';
}

export function parseUsers(raw: Buffer, userCount?: number): DeviceUserRecord[] {
  if (raw.length < 4) return [];
  const total = Math.min(raw.readUInt32LE(0), raw.length - 4);
  const body = raw.subarray(4, 4 + total);
  let size = userCount ? total / userCount : 72;
  if (size !== 28 && size !== 72) size = total % 72 === 0 ? 72 : 28;
  const out: DeviceUserRecord[] = [];
  for (let o = 0; o + size <= body.length; o += size) {
    const r = body.subarray(o, o + size);
    if (size === 72) {
      out.push({ uid: r.readUInt16LE(0), privilege: r[2], password: cstr(r.subarray(3, 11)), name: cstr(r.subarray(11, 35)), cardNo: r.readUInt32LE(35), userId: cstr(r.subarray(48, 72)) });
    } else {
      out.push({ uid: r.readUInt16LE(0), privilege: r[2], password: cstr(r.subarray(3, 8)), name: cstr(r.subarray(8, 16)), cardNo: r.readUInt32LE(16), userId: String(r.readUInt32LE(24)) });
    }
  }
  return out.filter((u) => u.uid > 0);
}

/** Attendance records come in 40-, 16- or 8-byte layouts depending on the firmware. */
export function parsePunches(raw: Buffer, logCount: number | undefined, users: DeviceUserRecord[] = []): DevicePunchRecord[] {
  if (raw.length < 4) return [];
  const total = Math.min(raw.readUInt32LE(0), raw.length - 4);
  const body = raw.subarray(4, 4 + total);
  let size = logCount ? total / logCount : 0;
  if (![8, 16, 40].includes(size)) size = total % 40 === 0 ? 40 : total % 16 === 0 ? 16 : 8;
  const byUid = new Map(users.map((u) => [u.uid, u.userId]));
  const out: DevicePunchRecord[] = [];
  const latest = Date.now() + 2 * 86400_000;
  for (let o = 0; o + size <= body.length; o += size) {
    const r = body.subarray(o, o + size);
    let userId: string;
    let t: number;
    let state: number;
    if (size === 40) {
      userId = cstr(r.subarray(2, 26));
      state = r[26];
      t = r.readUInt32LE(27);
    } else if (size === 16) {
      userId = String(r.readUInt32LE(0));
      t = r.readUInt32LE(4);
      state = r[8];
    } else {
      const uid = r.readUInt16LE(0);
      userId = byUid.get(uid) ?? String(uid);
      state = r[2];
      t = r.readUInt32LE(3);
    }
    const punchTime = decodeZkTime(t);
    // skip blank slots and garbage dates (device clock never set, corrupted record)
    if (!userId || Number.isNaN(punchTime.getTime()) || punchTime.getFullYear() < 2000 || punchTime.getTime() > latest) continue;
    out.push({ deviceUserId: userId, punchTime, state });
  }
  return out;
}

/**
 * Real ZKTeco driver (uFace 800 Plus and compatible terminals) over TCP.
 * Each call opens a session, does its work and disconnects; DevicesService
 * queues calls per device because terminals allow one session at a time.
 */
export class RealZktecoClient implements ZktecoClient {
  readonly mode = 'real' as const;

  constructor(
    private timeoutMs = 10000,
    private commKey = 0,
  ) {}

  private async session<T>(t: DeviceTarget, fn: (s: ZkSession) => Promise<T>): Promise<T> {
    const s = new ZkSession(t.ip, t.port, this.timeoutMs);
    try {
      await s.connect(this.commKey);
      return await fn(s);
    } finally {
      await s.close().catch(() => undefined);
    }
  }

  private async sizes(s: ZkSession): Promise<Sizes> {
    const p = await s.command(CMD.GET_FREE_SIZES, undefined, 'read counts');
    const d = p.data;
    if (p.command !== CMD.ACK_OK || d.length < 80) return {};
    return {
      userCount: d.readInt32LE(16),
      fingerCount: d.readInt32LE(24),
      logCount: d.readInt32LE(32),
      logCapacity: d.readInt32LE(64),
      faceCount: d.length >= 92 ? d.readInt32LE(80) : undefined,
    };
  }

  private async readUsers(s: ZkSession, userCount?: number) {
    if (userCount === 0) return [];
    return parseUsers(await s.readTable(CMD.USERTEMP_RRQ, ZkSession.FCT_USER, 0, 'user list'), userCount);
  }

  ping(t: DeviceTarget) {
    return this.session(t, async () => undefined);
  }

  getInfo(t: DeviceTarget): Promise<DeviceInfo> {
    return this.session(t, async (s) => {
      const sizes = await this.sizes(s);
      const serialNumber = await s.option('~SerialNumber');
      const deviceModel = await s.option('~DeviceName');
      const platform = await s.option('~Platform');
      const v = await s.command(CMD.GET_VERSION, undefined, 'read firmware');
      const firmware = v.command === CMD.ACK_OK ? cstr(v.data) || undefined : undefined;
      const tm = await s.command(CMD.GET_TIME, undefined, 'read clock');
      const deviceTime = tm.command === CMD.ACK_OK && tm.data.length >= 4 ? decodeZkTime(tm.data.readUInt32LE(0)).toISOString() : undefined;
      return { ...sizes, serialNumber, deviceModel, platform, firmware, deviceTime };
    });
  }

  getPunches(t: DeviceTarget): Promise<DevicePunchRecord[]> {
    return this.session(t, async (s) => {
      const { logCount, userCount } = await this.sizes(s);
      if (logCount === 0) return [];
      const raw = await s.readTable(CMD.ATTLOG_RRQ, 0, 0, 'attendance log');
      let punches = parsePunches(raw, logCount);
      // 8-byte records carry only the slot number: look the user IDs up
      if (punches.length && raw.length > 4 && logCount && raw.readUInt32LE(0) / logCount === 8) {
        punches = parsePunches(raw, logCount, await this.readUsers(s, userCount));
      }
      return punches;
    });
  }

  getUsers(t: DeviceTarget): Promise<DeviceUserRecord[]> {
    return this.session(t, async (s) => {
      const { userCount } = await this.sizes(s);
      return (await this.readUsers(s, userCount)).sort((a, b) => a.uid - b.uid);
    });
  }

  upsertUsers(t: DeviceTarget, users: DeviceUserInput[]): Promise<UpsertResult> {
    return this.session(t, async (s) => {
      const { userCount } = await this.sizes(s);
      const raw = userCount ? await s.readTable(CMD.USERTEMP_RRQ, ZkSession.FCT_USER, 0, 'user list') : Buffer.alloc(0);
      const existing = parseUsers(raw, userCount);
      const small = userCount ? raw.length > 4 && raw.readUInt32LE(0) / userCount === 28 : false;
      const plan = planUpserts(existing, users);
      for (const u of plan.writes) {
        if (small && !/^\d+$/.test(u.userId)) throw new DeviceError(`This device only accepts numeric user IDs; "${u.userId}" cannot be sent.`, 'rejected');
        await s.ok(CMD.USER_WRQ, small ? packUser28(u) : packUser72(u), `save user ${u.userId}`);
      }
      if (plan.writes.length) await s.command(CMD.REFRESHDATA, undefined, 'refresh');
      return { created: plan.created, updated: plan.updated };
    });
  }

  deleteUser(t: DeviceTarget, userId: string): Promise<boolean> {
    return this.session(t, async (s) => {
      const { userCount } = await this.sizes(s);
      const u = findDeviceUser(await this.readUsers(s, userCount), userId);
      if (!u) return false;
      const data = Buffer.alloc(2);
      data.writeUInt16LE(u.uid, 0);
      await s.ok(CMD.DELETE_USER, data, `delete user ${userId}`);
      await s.command(CMD.REFRESHDATA, undefined, 'refresh');
      return true;
    });
  }

  clearTemplates(t: DeviceTarget, userId: string): Promise<void> {
    return this.session(t, async (s) => {
      const { userCount } = await this.sizes(s);
      const u = findDeviceUser(await this.readUsers(s, userCount), userId);
      if (!u) throw new DeviceError(`User ID ${userId} is not on the device.`, 'rejected');
      for (let finger = 0; finger < 10; finger++) {
        const data = Buffer.alloc(3);
        data.writeUInt16LE(u.uid, 0);
        data.writeUInt8(finger, 2);
        await s.command(CMD.DELETE_USERTEMP, data, 'delete fingerprint'); // "no template" replies are fine
      }
      await s.command(CMD.REFRESHDATA, undefined, 'refresh');
    });
  }

  setTime(t: DeviceTarget, time: Date) {
    return this.session(t, async (s) => {
      const data = Buffer.alloc(4);
      data.writeUInt32LE(encodeZkTime(time), 0);
      await s.ok(CMD.SET_TIME, data, 'set clock');
      await s.command(CMD.REFRESHDATA, undefined, 'refresh');
    });
  }

  restart(t: DeviceTarget) {
    return this.session(t, async (s) => {
      await s.command(CMD.RESTART, undefined, 'restart').catch(() => undefined); // the device may drop the line at once
    });
  }
}
