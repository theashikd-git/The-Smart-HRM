export type DeviceStatus = 'UNKNOWN' | 'ONLINE' | 'OFFLINE';

export interface Device {
  id: number;
  name: string;
  ipAddress: string;
  port: number;
  location: string | null;
  isActive: boolean;
  status: DeviceStatus;
  serialNumber: string | null;
  deviceModel: string | null;
  firmware: string | null;
  userCount: number | null;
  logCount: number | null;
  lastSeenAt: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
}

export interface DeviceSettings {
  mode: 'mock' | 'real';
  timeoutMs?: number;
  commKeySet?: boolean;
  autoSyncMinutes: number;
  heartbeatSeconds: number;
}

export interface ActionResult<T = unknown> {
  success: boolean;
  message: string;
  records?: number;
  data?: T;
}

export interface DeviceUser {
  uid: number;
  userId: string;
  name: string;
  cardNo?: number;
}

export interface EnrollableUser {
  id: number;
  name: string;
  employeeId: string;
  role: string;
  deviceUserId?: string;
}

export interface DeviceLogRow {
  id: number;
  action: string;
  success: boolean;
  message: string | null;
  records: number | null;
  automatic: boolean;
  createdAt: string;
  triggeredBy: { id: number; name: string } | null;
}

export interface PunchRow {
  id: number;
  deviceUserId: string;
  punchTime: string;
  user: { id: number; name: string; employeeId: string } | null;
}

export const ACTION_LABELS: Record<string, string> = {
  TEST_CONNECTION: 'Test connection',
  SYNC_PUNCHES: 'Sync from device',
  SYNC_TIME: 'Sync device time',
  RESTART: 'Restart',
  PUSH_USER: 'Push employee',
  PUSH_ALL_USERS: 'Bulk sync employees',
  DELETE_USER: 'Delete from device',
  CLEAR_TEMPLATES: 'Clear templates',
  READ_USERS: 'Read device users',
};

export function fmtDate(v: string | null) {
  return v ? new Date(v).toLocaleString() : 'Never';
}

/** "001" in HRM and "1" typed on the terminal are the same person. */
export const normDeviceId = (id: string | null | undefined) => {
  const s = String(id ?? '').trim();
  return /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, '') : s;
};

/** Model/serial saved while the API ran in mock mode. */
export const hasMockInfo = (d: { deviceModel: string | null; serialNumber: string | null }) =>
  /mock/i.test(d.deviceModel ?? '') || /^MOCK-/.test(d.serialNumber ?? '');
