/**
 * Every call to a biometric terminal goes through this interface, so the rest
 * of the system never depends on a particular driver. Two implementations:
 *   - RealZktecoClient: real ZKTeco terminal (uFace 800 Plus etc.) over TCP port 4370 (default)
 *   - MockZktecoClient: in-memory test terminal, only when DEVICE_MODE=mock is set on purpose
 */
export interface DeviceTarget {
  ip: string;
  port: number;
}

export interface DeviceInfo {
  serialNumber?: string;
  deviceModel?: string;
  firmware?: string;
  platform?: string;
  userCount?: number;
  logCount?: number;
  logCapacity?: number;
  fingerCount?: number;
  faceCount?: number;
  deviceTime?: string;
}

export interface DevicePunchRecord {
  deviceUserId: string;
  punchTime: Date;
  /** Verify state / punch type as reported by the device (informational). */
  state?: number;
}

export interface DeviceUserRecord {
  /** Internal slot number on the device (1..65535). Fingerprints and faces belong to the slot. */
  uid: number;
  /** User ID shown on the device (the employee's Device User ID). */
  userId: string;
  name: string;
  /** RFID card number, 0 when none. */
  cardNo?: number;
  /** 0 = normal user, 14 = device administrator. */
  privilege?: number;
  password?: string;
}

/** What HRM wants on the device for one person; the driver picks the slot. */
export interface DeviceUserInput {
  userId: string;
  name: string;
  cardNo?: number;
  /** When the Device User ID was changed: the old ID, so the same slot (and its fingerprints) is reused. */
  previousUserId?: string;
}

export interface UpsertResult {
  created: number;
  updated: number;
}

export interface ZktecoClient {
  readonly mode: 'mock' | 'real';
  /** Cheap reachability check used by the heartbeat. */
  ping(target: DeviceTarget): Promise<void>;
  getInfo(target: DeviceTarget): Promise<DeviceInfo>;
  getPunches(target: DeviceTarget): Promise<DevicePunchRecord[]>;
  getUsers(target: DeviceTarget): Promise<DeviceUserRecord[]>;
  /** Add or update users, matched by User ID. Existing slots, fingerprints, admin rights and passwords are kept. */
  upsertUsers(target: DeviceTarget, users: DeviceUserInput[]): Promise<UpsertResult>;
  /** Returns false when no user with that ID is on the device. */
  deleteUser(target: DeviceTarget, userId: string): Promise<boolean>;
  clearTemplates(target: DeviceTarget, userId: string): Promise<void>;
  setTime(target: DeviceTarget, time: Date): Promise<void>;
  restart(target: DeviceTarget): Promise<void>;
}

export const ZKTECO_CLIENT = Symbol('ZKTECO_CLIENT');

/**
 * Device user IDs are digits. "001" in HRM and "1" typed on the terminal keypad
 * are the same person, so leading zeros are ignored when matching.
 */
export function normalizeDeviceUserId(id: string | number | null | undefined): string {
  const s = String(id ?? '').trim();
  return /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, '') : s;
}

/**
 * Works out which slot each user goes into. A user whose ID (or previous ID)
 * is already on the device keeps that slot and its admin rights, password and,
 * when HRM has none, its card. New users get the next free slot.
 */
export function planUpserts(existing: DeviceUserRecord[], inputs: DeviceUserInput[]) {
  const byId = new Map<string, DeviceUserRecord>();
  existing.forEach((u) => byId.set(normalizeDeviceUserId(u.userId), u));
  const used = new Set(existing.map((u) => u.uid));
  let next = 1;
  const nextFree = () => {
    while (used.has(next)) next++;
    if (next > 65535) throw new Error('The device has no free user slots left');
    used.add(next);
    return next;
  };
  const writes: DeviceUserRecord[] = [];
  let created = 0;
  let updated = 0;
  for (const u of inputs) {
    const key = normalizeDeviceUserId(u.userId);
    const old = byId.get(key) ?? (u.previousUserId ? byId.get(normalizeDeviceUserId(u.previousUserId)) : undefined);
    if (old) {
      byId.delete(normalizeDeviceUserId(old.userId));
      updated++;
    } else {
      created++;
    }
    const rec: DeviceUserRecord = {
      uid: old?.uid ?? nextFree(),
      userId: u.userId,
      name: u.name,
      cardNo: u.cardNo || old?.cardNo || 0,
      privilege: old?.privilege ?? 0,
      password: old?.password ?? '',
    };
    byId.set(key, rec);
    writes.push(rec);
  }
  return { writes, created, updated };
}

export function findDeviceUser(existing: DeviceUserRecord[], userId: string) {
  const key = normalizeDeviceUserId(userId);
  return existing.find((u) => normalizeDeviceUserId(u.userId) === key);
}
