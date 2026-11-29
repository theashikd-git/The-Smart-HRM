import * as net from 'net';

/**
 * Minimal ZKTeco "standalone SDK" protocol over TCP, as spoken by the uFace 800 Plus
 * and other ZEM-based terminals on port 4370. Ported from the pyzk reference
 * implementation, with strict timeouts and readable errors.
 *
 * Every TCP frame is: 50 50 82 7d | uint32 payload length | payload.
 * Every payload is:   uint16 command | uint16 checksum | uint16 session | uint16 reply | data.
 */
export const CMD = {
  CONNECT: 1000,
  EXIT: 1001,
  RESTART: 1004,
  REFRESHDATA: 1013,
  GET_VERSION: 1100,
  AUTH: 1102,
  PREPARE_DATA: 1500,
  DATA: 1501,
  FREE_DATA: 1502,
  DATA_WRRQ: 1503,
  DATA_RDY: 1504,
  USER_WRQ: 8,
  USERTEMP_RRQ: 9,
  OPTIONS_RRQ: 11,
  ATTLOG_RRQ: 13,
  DELETE_USER: 18,
  DELETE_USERTEMP: 19,
  GET_FREE_SIZES: 50,
  GET_TIME: 201,
  SET_TIME: 202,
  REG_EVENT: 500,
  ACK_OK: 2000,
  ACK_ERROR: 2001,
  ACK_DATA: 2002,
  ACK_UNAUTH: 2005,
} as const;

const USHRT_MAX = 65535;
const MAX_CHUNK = 0xffc0;
const FCT_USER = 5;

export type DeviceErrorKind = 'timeout' | 'refused' | 'unreachable' | 'closed' | 'protocol' | 'auth' | 'rejected';

/** A failure talking to a terminal, with a message written for the HR user. */
export class DeviceError extends Error {
  constructor(message: string, readonly kind: DeviceErrorKind) {
    super(message);
    this.name = 'DeviceError';
  }
  /** True when the device could not be reached at all (status goes OFFLINE). */
  get isConnection() {
    return this.kind === 'timeout' || this.kind === 'refused' || this.kind === 'unreachable' || this.kind === 'closed';
  }
}

export interface ZkPacket {
  command: number;
  session: number;
  reply: number;
  data: Buffer;
}

export function zkChecksum(p: Buffer): number {
  let sum = 0;
  let i = 0;
  for (; i + 1 < p.length; i += 2) {
    sum += p.readUInt16LE(i);
    if (sum > USHRT_MAX) sum -= USHRT_MAX;
  }
  if (i < p.length) sum += p[p.length - 1];
  while (sum > USHRT_MAX) sum -= USHRT_MAX;
  sum = ~sum;
  while (sum < 0) sum += USHRT_MAX;
  return sum & 0xffff;
}

/** Builds one TCP frame. The checksum is taken with the old reply id, then the id is bumped (as the device expects). */
export function buildFrame(command: number, session: number, replyId: number, data: Buffer = Buffer.alloc(0)) {
  const body = Buffer.alloc(8 + data.length);
  body.writeUInt16LE(command, 0);
  body.writeUInt16LE(0, 2);
  body.writeUInt16LE(session, 4);
  body.writeUInt16LE(replyId, 6);
  data.copy(body, 8);
  body.writeUInt16LE(zkChecksum(body), 2);
  let next = replyId + 1;
  if (next >= USHRT_MAX) next -= USHRT_MAX;
  body.writeUInt16LE(next, 6);
  const top = Buffer.alloc(8);
  top.writeUInt16LE(0x5050, 0);
  top.writeUInt16LE(0x7d82, 2);
  top.writeUInt32LE(body.length, 4);
  return Buffer.concat([top, body]);
}

/** The "comm key" answer the device asks for when a communication password is set (pyzk make_commkey). */
export function makeCommKey(key: number, sessionId: number, ticks = 50): Buffer {
  let k = 0;
  for (let i = 0; i < 32; i++) {
    k = key & (2 ** i) ? (k * 2 + 1) : k * 2; // bit order is reversed on purpose
    k = k >>> 0;
  }
  k = (k + sessionId) >>> 0;
  const b = Buffer.alloc(4);
  b.writeUInt32LE(k, 0);
  b[0] ^= 'Z'.charCodeAt(0);
  b[1] ^= 'K'.charCodeAt(0);
  b[2] ^= 'S'.charCodeAt(0);
  b[3] ^= 'O'.charCodeAt(0);
  const swapped = Buffer.from([b[2], b[3], b[0], b[1]]);
  const B = ticks & 0xff;
  return Buffer.from([swapped[0] ^ B, swapped[1] ^ B, B, swapped[3] ^ B]);
}

/** ZKTeco packs date/time into one 32-bit number (device local time). */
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

export const cstr = (b: Buffer) => {
  const z = b.indexOf(0);
  return (z >= 0 ? b.subarray(0, z) : b).toString('latin1').trim();
};

/** One connected session with a terminal. Terminals allow one session at a time. */
export class ZkSession {
  private sock?: net.Socket;
  private rx = Buffer.alloc(0);
  private packets: ZkPacket[] = [];
  private waiter?: { resolve: (p: ZkPacket) => void; reject: (e: Error) => void };
  private failure?: DeviceError;
  private session = 0;
  private replyId = USHRT_MAX - 1;

  constructor(
    readonly ip: string,
    readonly port: number,
    private timeoutMs = 10000,
  ) {}

  private get where() {
    return `${this.ip}:${this.port}`;
  }

  private socketError(e: NodeJS.ErrnoException): DeviceError {
    const secs = Math.round(this.timeoutMs / 1000);
    switch (e.code) {
      case 'ECONNREFUSED':
        return new DeviceError(
          `${this.ip} answered but refused port ${this.port}. The device's communication port is probably different: check Menu > COMM > Ethernet (or PC Connection) on the terminal; the usual port is 4370.`,
          'refused',
        );
      case 'ETIMEDOUT':
        return new DeviceError(`No answer from ${this.where} within ${secs} s. Check the device is switched on, the IP address is right, and this computer is on the same network (try "ping ${this.ip}").`, 'timeout');
      case 'EHOSTUNREACH':
      case 'ENETUNREACH':
      case 'EHOSTDOWN':
        return new DeviceError(`This computer has no network route to ${this.ip} (${e.code}). Check the network cable and that the device IP is in the same range as this computer.`, 'unreachable');
      case 'ECONNRESET':
      case 'EPIPE':
        return new DeviceError(`The device at ${this.where} closed the connection. Another program (for example ZKTime or ZKBio) may be connected to it; close that program and try again.`, 'closed');
      default:
        return new DeviceError(`Cannot talk to ${this.where}: ${e.message}`, 'unreachable');
    }
  }

  private fail(err: DeviceError) {
    if (!this.failure) this.failure = err;
    const w = this.waiter;
    this.waiter = undefined;
    w?.reject(this.failure);
  }

  private onData(chunk: Buffer) {
    this.rx = Buffer.concat([this.rx, chunk]);
    while (this.rx.length >= 8) {
      if (this.rx.readUInt16LE(0) !== 0x5050 || this.rx.readUInt16LE(2) !== 0x7d82) {
        this.fail(new DeviceError(`Something answered on ${this.where}, but it is not a ZKTeco terminal. Check the port number (usually 4370).`, 'protocol'));
        this.sock?.destroy();
        return;
      }
      const len = this.rx.readUInt32LE(4);
      if (this.rx.length < 8 + len) return; // wait for the rest of the frame
      const body = this.rx.subarray(8, 8 + len);
      this.rx = this.rx.subarray(8 + len);
      if (body.length < 8) continue;
      const p: ZkPacket = { command: body.readUInt16LE(0), session: body.readUInt16LE(4), reply: body.readUInt16LE(6), data: Buffer.from(body.subarray(8)) };
      if (p.command === CMD.REG_EVENT) continue; // live punch events; we never ask for them
      if (this.waiter) {
        const w = this.waiter;
        this.waiter = undefined;
        w.resolve(p);
      } else {
        this.packets.push(p);
      }
    }
  }

  private nextPacket(what: string): Promise<ZkPacket> {
    if (this.failure) return Promise.reject(this.failure);
    const queued = this.packets.shift();
    if (queued) return Promise.resolve(queued);
    return new Promise<ZkPacket>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiter = undefined;
        const err =
          what === 'connect'
            ? new DeviceError(`Port ${this.port} on ${this.ip} is open but did not answer like a ZKTeco terminal. Check the port (usually 4370), and close other programs (ZKTime, ZKBio) that may be connected to the device.`, 'timeout')
            : new DeviceError(`The device at ${this.where} stopped answering (${what}). It may be busy; try again in a minute.`, 'timeout');
        this.failure = err;
        this.sock?.destroy();
        reject(err);
      }, this.timeoutMs);
      this.waiter = {
        resolve: (p) => { clearTimeout(timer); resolve(p); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      };
    });
  }

  private openSocket(): Promise<void> {
    return new Promise((resolve, reject) => {
      const sock = net.createConnection({ host: this.ip, port: this.port });
      this.sock = sock;
      sock.setNoDelay(true);
      let connected = false;
      const timer = setTimeout(() => {
        const e = Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' });
        sock.destroy();
        reject(this.socketError(e));
      }, this.timeoutMs);
      sock.on('connect', () => {
        connected = true;
        clearTimeout(timer);
        resolve();
      });
      sock.on('data', (c) => this.onData(c));
      // An 'error' listener is always attached, so a socket failure can never crash the API.
      sock.on('error', (e: NodeJS.ErrnoException) => {
        clearTimeout(timer);
        const err = this.socketError(e);
        if (!connected) reject(err);
        this.fail(err);
      });
      sock.on('close', () => {
        clearTimeout(timer);
        this.fail(new DeviceError(`The device at ${this.where} closed the connection.`, 'closed'));
      });
    });
  }

  /** Sends one command and returns the device's reply packet. */
  async command(command: number, data: Buffer = Buffer.alloc(0), what = `command ${command}`): Promise<ZkPacket> {
    if (this.failure) throw this.failure;
    if (!this.sock) throw new DeviceError('Not connected', 'closed');
    this.sock.write(buildFrame(command, this.session, this.replyId, data));
    const p = await this.nextPacket(what);
    this.replyId = p.reply;
    return p;
  }

  /** Like command(), but a reply other than ACK_OK is an error. */
  async ok(command: number, data?: Buffer, what?: string): Promise<ZkPacket> {
    const p = await this.command(command, data, what);
    if (p.command !== CMD.ACK_OK && p.command !== CMD.ACK_DATA && p.command !== CMD.DATA) {
      throw new DeviceError(`The device refused ${what ?? `command ${command}`} (reply code ${p.command}).`, 'rejected');
    }
    return p;
  }

  async connect(commKey = 0) {
    await this.openSocket();
    this.session = 0;
    this.replyId = USHRT_MAX - 1;
    let p = await this.command(CMD.CONNECT, undefined, 'connect');
    this.session = p.session;
    if (p.command === CMD.ACK_UNAUTH) {
      p = await this.command(CMD.AUTH, makeCommKey(commKey, this.session), 'comm key');
      if (p.command !== CMD.ACK_OK) {
        throw new DeviceError(
          commKey
            ? `The device rejected the communication key. DEVICE_COMM_KEY in backend/.env must match Menu > COMM > Comm Key (or "Connection password") on the terminal.`
            : `The device has a communication key (Comm Key / connection password) set. Put the same number in DEVICE_COMM_KEY in backend/.env and restart the backend, or set it to 0 on the terminal.`,
          'auth',
        );
      }
    } else if (p.command !== CMD.ACK_OK) {
      throw new DeviceError(`The device at ${this.where} did not accept the connection (reply code ${p.command}).`, 'protocol');
    }
  }

  async close() {
    if (!this.sock) return;
    if (!this.failure) {
      const quick = this.timeoutMs;
      this.timeoutMs = Math.min(quick, 2000);
      await this.command(CMD.EXIT, undefined, 'disconnect').catch(() => undefined);
    }
    this.failure ??= new DeviceError('Session closed', 'closed');
    this.sock.destroy();
    this.sock = undefined;
  }

  /** Reads a table (users, attendance log) using the buffered transfer the device uses for big data. */
  async readTable(command: number, fct = 0, ext = 0, what = 'data'): Promise<Buffer> {
    const req = Buffer.alloc(11);
    req.writeInt8(1, 0);
    req.writeInt16LE(command, 1);
    req.writeInt32LE(fct, 3);
    req.writeInt32LE(ext, 7);
    const first = await this.command(CMD.DATA_WRRQ, req, `read ${what}`);
    if (first.command === CMD.DATA) return first.data;
    if (first.command !== CMD.ACK_OK && first.command !== CMD.PREPARE_DATA) {
      throw new DeviceError(`The device refused to send the ${what} (reply code ${first.command}).`, 'rejected');
    }
    const size = first.data.length >= 5 ? first.data.readUInt32LE(1) : 0;
    const parts: Buffer[] = [];
    for (let start = 0; start < size; start += MAX_CHUNK) {
      parts.push(await this.readChunk(start, Math.min(MAX_CHUNK, size - start), what));
    }
    await this.command(CMD.FREE_DATA, undefined, 'free buffer').catch(() => undefined);
    return Buffer.concat(parts);
  }

  private async readChunk(start: number, size: number, what: string): Promise<Buffer> {
    const req = Buffer.alloc(8);
    req.writeInt32LE(start, 0);
    req.writeInt32LE(size, 4);
    let p = await this.command(CMD.DATA_RDY, req, `read ${what}`);
    if (p.command === CMD.DATA) return p.data;
    if (p.command !== CMD.PREPARE_DATA) {
      throw new DeviceError(`The device stopped sending the ${what} (reply code ${p.command}).`, 'rejected');
    }
    const parts: Buffer[] = [];
    let got = 0;
    while (got < size) {
      p = await this.nextPacket(`read ${what}`);
      if (p.command === CMD.DATA) {
        parts.push(p.data);
        got += p.data.length;
      } else if (p.command === CMD.ACK_OK) {
        break;
      } else if (p.command !== CMD.PREPARE_DATA) {
        throw new DeviceError(`Unexpected reply ${p.command} while reading the ${what}.`, 'protocol');
      }
    }
    if (p.command !== CMD.ACK_OK) {
      const done = await this.nextPacket(`read ${what}`);
      if (done.command !== CMD.ACK_OK) this.packets.unshift(done);
    }
    if (got < size) throw new DeviceError(`The device sent only ${got} of ${size} bytes of the ${what}. Try again.`, 'protocol');
    return Buffer.concat(parts);
  }

  /** Reads a device option such as ~SerialNumber; undefined when the device does not know it. */
  async option(name: string): Promise<string | undefined> {
    const p = await this.command(CMD.OPTIONS_RRQ, Buffer.from(`${name}\0`, 'latin1'), `read ${name}`);
    if (p.command !== CMD.ACK_OK) return undefined;
    const text = cstr(p.data);
    const eq = text.indexOf('=');
    const v = (eq >= 0 ? text.slice(eq + 1) : text).trim();
    return v || undefined;
  }

  static readonly FCT_USER = FCT_USER;
}

export function errMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === 'object' && 'message' in e) return String((e as any).message);
  if (e && typeof e === 'object' && 'err' in e) return errMessage((e as any).err);
  return String(e);
}
