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

interface MockTerminal {
  users: Map<number, DeviceUserRecord>;
  punches: DevicePunchRecord[];
  lastPunchAt: number;
  clockOffsetMs: number;
}

const OFFLINE_PREFIX = '192.0.2.'; // TEST-NET-1: always "offline" in mock mode

/**
 * In-memory TEST terminal. Only used when DEVICE_MODE=mock is set on purpose;
 * it never talks to real hardware and its punches are invented. Each terminal is
 * keyed by ip:port and keeps its users and punch log for as long as the API
 * runs. Enrolled users "punch" a few times between pulls so Sync from Device
 * has something to bring in. Any IP starting with 192.0.2. behaves as an
 * unreachable device, so the offline path can be tried without hardware.
 */
export class MockZktecoClient implements ZktecoClient {
  readonly mode = 'mock' as const;
  private terminals = new Map<string, MockTerminal>();

  private async terminal(t: DeviceTarget): Promise<MockTerminal> {
    await new Promise((r) => setTimeout(r, 150));
    if (t.ip.startsWith(OFFLINE_PREFIX)) {
      throw new Error(`Mock device at ${t.ip}:${t.port} is not reachable (192.0.2.x is the offline test range)`);
    }
    const key = `${t.ip}:${t.port}`;
    let term = this.terminals.get(key);
    if (!term) {
      term = { users: new Map(), punches: [], lastPunchAt: Date.now() - 8 * 3600_000, clockOffsetMs: 95_000 };
      this.terminals.set(key, term);
    }
    this.simulatePunches(term);
    return term;
  }

  /** Each enrolled user punches roughly once per simulated hour since the last pull. */
  private simulatePunches(term: MockTerminal) {
    const now = Date.now();
    if (term.users.size === 0) {
      term.lastPunchAt = now;
      return;
    }
    const hours = Math.min(12, Math.floor((now - term.lastPunchAt) / 3600_000));
    const users = [...term.users.values()];
    const count = Math.max(1, hours) * Math.min(users.length, 3);
    for (let i = 0; i < count; i++) {
      const u = users[Math.floor(Math.random() * users.length)];
      const at = term.lastPunchAt + Math.floor(Math.random() * Math.max(1, now - term.lastPunchAt));
      term.punches.push({ deviceUserId: u.userId, punchTime: new Date(Math.floor(at / 1000) * 1000) });
    }
    term.lastPunchAt = now;
  }

  async getInfo(t: DeviceTarget): Promise<DeviceInfo> {
    const term = await this.terminal(t);
    return {
      serialNumber: `MOCK-${t.ip.split('.').join('')}-${t.port}`,
      deviceModel: 'Test terminal (mock, no hardware)',
      firmware: 'Ver 6.60 (mock)',
      userCount: term.users.size,
      logCount: term.punches.length,
      logCapacity: 100000,
      deviceTime: new Date(Date.now() + term.clockOffsetMs).toISOString(),
    };
  }

  async getPunches(t: DeviceTarget) {
    return [...(await this.terminal(t)).punches];
  }

  async getUsers(t: DeviceTarget) {
    return [...(await this.terminal(t)).users.values()].sort((a, b) => a.uid - b.uid);
  }

  async ping(t: DeviceTarget) {
    await this.terminal(t);
  }

  async upsertUsers(t: DeviceTarget, users: DeviceUserInput[]): Promise<UpsertResult> {
    const term = await this.terminal(t);
    const plan = planUpserts([...term.users.values()], users);
    plan.writes.forEach((u) => term.users.set(u.uid, { ...u }));
    return { created: plan.created, updated: plan.updated };
  }

  async deleteUser(t: DeviceTarget, userId: string) {
    const term = await this.terminal(t);
    const u = findDeviceUser([...term.users.values()], userId);
    if (!u) return false;
    term.users.delete(u.uid);
    return true;
  }

  async clearTemplates(t: DeviceTarget, userId: string) {
    const term = await this.terminal(t);
    if (!findDeviceUser([...term.users.values()], userId)) throw new Error(`User ID ${userId} is not on the device`);
  }

  async setTime(t: DeviceTarget, _time: Date) {
    (await this.terminal(t)).clockOffsetMs = 0;
  }

  async restart(t: DeviceTarget) {
    await this.terminal(t);
  }
}
