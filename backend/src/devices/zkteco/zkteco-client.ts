/**
 * Every call to a biometric terminal goes through this interface, so the rest
 * of the system never depends on a particular driver. Two implementations:
 *   - MockZktecoClient: no hardware needed (default)
 *   - NodeZklibClient:  real ZKTeco terminal over TCP/UDP via node-zklib
 * Switch with one environment variable: DEVICE_MODE=mock | real
 */
export interface DeviceTarget {
  ip: string;
  port: number;
}

export interface DeviceInfo {
  serialNumber?: string;
  deviceModel?: string;
  firmware?: string;
  userCount?: number;
  logCount?: number;
  logCapacity?: number;
  deviceTime?: string;
}

export interface DevicePunchRecord {
  deviceUserId: string;
  punchTime: Date;
}

export interface DeviceUserRecord {
  /** Internal slot number on the device (1..65535). */
  uid: number;
  /** User ID shown on the device; we use the Employee ID. */
  userId: string;
  name: string;
  /** RFID card number, 0 when none. */
  cardNo?: number;
}

export interface ZktecoClient {
  readonly mode: 'mock' | 'real';
  getInfo(target: DeviceTarget): Promise<DeviceInfo>;
  getPunches(target: DeviceTarget): Promise<DevicePunchRecord[]>;
  getUsers(target: DeviceTarget): Promise<DeviceUserRecord[]>;
  setUser(target: DeviceTarget, user: DeviceUserRecord): Promise<void>;
  deleteUser(target: DeviceTarget, uid: number): Promise<void>;
  clearTemplates(target: DeviceTarget, uid: number): Promise<void>;
  setTime(target: DeviceTarget, time: Date): Promise<void>;
  restart(target: DeviceTarget): Promise<void>;
}

export const ZKTECO_CLIENT = Symbol('ZKTECO_CLIENT');
