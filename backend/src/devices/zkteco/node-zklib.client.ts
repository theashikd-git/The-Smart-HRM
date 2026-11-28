import {
  DeviceInfo,
  DevicePunchRecord,
  DeviceTarget,
  DeviceUserRecord,
  ZktecoClient,
} from './zkteco-client';

// ZKTeco protocol command codes (from the ZK standalone SDK protocol).
const CMD_USER_WRQ = 8;
const CMD_DELETE_USER = 18;
const CMD_DELETE_USERTEMP = 19;
const CMD_GET_TIME = 201;
const CMD_SET_TIME = 202;
const CMD_RESTART = 1004;
const CMD_REFRESHDATA = 1013;

/** ZKTeco packs date/time into one 32-bit number. */
export function encodeZkTime(d: Date): number {
  return (
    ((d.getFullYear() % 100) * 12 * 31 + d.getMonth() * 31 + d.getDate() - 1) * 86400 +
    (d.getHours() * 60 + d.getMinutes()) * 60 +
    d.getSeconds()
  );
}

export function decodeZkTime(t: number): Date {
  const second = t % 60; t = Math.floor(t / 60);
  const minute = t % 60; t = Math.floor(t / 60);
  const hour = t % 24; t = Math.floor(t / 24);
  const day = (t % 31) + 1; t = Math.floor(t / 31);
  const month = t % 12; t = Math.floor(t / 12);
  return new Date(t + 2000, month, day, hour, minute, second);
}

/** 72-byte user record used by uFace / firmware 6.60 terminals. */
export function packUser72(u: DeviceUserRecord): Buffer {
  const buf = Buffer.alloc(72);
  buf.writeUInt16LE(u.uid, 0);
  buf.writeUInt8(0, 2); // privilege: normal user
  buf.write(u.name.slice(0, 23), 11, 'ascii');
  buf.writeUInt32LE(u.cardNo ?? 0, 35);
  buf.write('1', 40, 'ascii'); // group
  buf.write(u.userId.slice(0, 8), 48, 'ascii');
  return buf;
}

/**
 * Real ZKTeco driver (uFace 800 Plus and compatible) built on node-zklib.
 * Each call opens a session, does its work and disconnects; the DevicesService
 * queues calls per device because terminals allow one session at a time.
 * Written against the ZK protocol, not yet verified on a physical device.
 */
export class NodeZklibClient implements ZktecoClient {
  readonly mode = 'real' as const;

  constructor(private timeoutMs = 10000, private inport = 5200) {}

  private async session<T>(t: DeviceTarget, fn: (zk: any) => Promise<T>): Promise<T> {
    let ZKLib: any;
    try {
      // Loaded lazily so mock mode never needs the package.
      ZKLib = require('node-zklib');
    } catch {
      throw new Error('node-zklib is not installed. Run "npm install" in the backend folder.');
    }
    const zk = new ZKLib(t.ip, t.port, this.timeoutMs, this.inport);
    try {
      await zk.createSocket();
    } catch (e) {
      throw new Error(`Cannot connect to ${t.ip}:${t.port}: ${errMessage(e)}`);
    }
    try {
      return await fn(zk);
    } finally {
      await zk.disconnect().catch(() => undefined);
    }
  }

  getInfo(t: DeviceTarget): Promise<DeviceInfo> {
    return this.session(t, async (zk) => {
      const info = await zk.getInfo();
      let deviceTime: string | undefined;
      try {
        const reply: Buffer = await zk.executeCmd(CMD_GET_TIME, '');
        if (reply && reply.length >= 12) deviceTime = decodeZkTime(reply.readUInt32LE(8)).toISOString();
      } catch {
        // time is optional
      }
      return {
        userCount: info?.userCounts,
        logCount: info?.logCounts,
        logCapacity: info?.logCapacity,
        deviceTime,
      };
    });
  }

  getPunches(t: DeviceTarget): Promise<DevicePunchRecord[]> {
    return this.session(t, async (zk) => {
      const res = await zk.getAttendances();
      const rows: any[] = res?.data ?? [];
      return rows
        .filter((r) => r && r.recordTime)
        .map((r) => ({ deviceUserId: String(r.deviceUserId).trim(), punchTime: new Date(r.recordTime) }));
    });
  }

  getUsers(t: DeviceTarget): Promise<DeviceUserRecord[]> {
    return this.session(t, async (zk) => {
      const res = await zk.getUsers();
      const rows: any[] = res?.data ?? [];
      return rows.map((u) => ({ uid: u.uid, userId: String(u.userId), name: u.name, cardNo: u.cardno }));
    });
  }

  setUser(t: DeviceTarget, user: DeviceUserRecord) {
    return this.session(t, async (zk) => {
      await zk.executeCmd(CMD_USER_WRQ, packUser72(user));
      await zk.executeCmd(CMD_REFRESHDATA, '');
    });
  }

  deleteUser(t: DeviceTarget, uid: number) {
    return this.session(t, async (zk) => {
      const data = Buffer.alloc(2);
      data.writeUInt16LE(uid, 0);
      await zk.executeCmd(CMD_DELETE_USER, data);
      await zk.executeCmd(CMD_REFRESHDATA, '');
    });
  }

  clearTemplates(t: DeviceTarget, uid: number) {
    return this.session(t, async (zk) => {
      for (let finger = 0; finger < 10; finger++) {
        const data = Buffer.alloc(3);
        data.writeUInt16LE(uid, 0);
        data.writeUInt8(finger, 2);
        await zk.executeCmd(CMD_DELETE_USERTEMP, data).catch(() => undefined);
      }
      await zk.executeCmd(CMD_REFRESHDATA, '');
    });
  }

  setTime(t: DeviceTarget, time: Date) {
    return this.session(t, async (zk) => {
      const data = Buffer.alloc(4);
      data.writeUInt32LE(encodeZkTime(time), 0);
      await zk.executeCmd(CMD_SET_TIME, data);
      await zk.executeCmd(CMD_REFRESHDATA, '');
    });
  }

  restart(t: DeviceTarget) {
    return this.session(t, async (zk) => {
      await zk.executeCmd(CMD_RESTART, '');
    });
  }
}

export function errMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === 'object' && 'message' in e) return String((e as any).message);
  if (e && typeof e === 'object' && 'err' in e) return errMessage((e as any).err);
  return String(e);
}
