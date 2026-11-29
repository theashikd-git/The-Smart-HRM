import * as net from 'net';
import { CMD, buildFrame, encodeZkTime, makeCommKey } from '../src/devices/zkteco/zk-protocol';
import { packUser72, parseUsers } from '../src/devices/zkteco/real-zkteco.client';
import { DeviceUserRecord } from '../src/devices/zkteco/zkteco-client';

/**
 * A simulated ZKTeco terminal speaking the TCP protocol on a local port, used
 * to test the real driver without hardware. It follows the reply sequence of
 * real terminals (as documented by the pyzk project): small tables come back
 * as one CMD_DATA reply, big ones through PREPARE_DATA + chunked DATA_RDY reads.
 */
export interface FakeOptions {
  commKey?: number;
  users?: DeviceUserRecord[];
  punches?: { userId: string; time: Date }[];
  /** Split every reply into tiny TCP writes to test frame reassembly. */
  fragment?: boolean;
  /** Accept the TCP connection but never answer. */
  silent?: boolean;
  /** Answer like a web server (wrong port). */
  http?: boolean;
  serial?: string;
}

export class FakeTerminal {
  server: net.Server;
  port = 0;
  users: Map<number, DeviceUserRecord>;
  punches: { userId: string; time: Date }[];
  clockOffsetMs = 3 * 60_000;
  sessions = 0;
  commands: number[] = [];

  constructor(private o: FakeOptions = {}) {
    this.users = new Map((o.users ?? []).map((u) => [u.uid, { ...u }]));
    this.punches = o.punches ?? [];
    this.server = net.createServer((s) => this.handle(s));
  }

  start(): Promise<number> {
    return new Promise((r) => this.server.listen(0, '127.0.0.1', () => r((this.port = (this.server.address() as net.AddressInfo).port))));
  }

  stop(): Promise<void> {
    return new Promise((r) => this.server.close(() => r()));
  }

  private handle(sock: net.Socket) {
    this.sessions++;
    sock.on('error', () => undefined);
    if (this.o.silent) {
      sock.resume(); // read and ignore everything
      return;
    }
    if (this.o.http) {
      sock.once('data', () => sock.end('HTTP/1.1 400 Bad Request\r\n\r\n'));
      return;
    }
    const session = 4242 + this.sessions;
    let authed = !this.o.commKey;
    let rx = Buffer.alloc(0);
    let pending: Buffer | null = null; // prepared table
    const send = (cmd: number, reply: number, data: Buffer = Buffer.alloc(0)) => {
      const f = buildFrame(cmd, session, reply, data);
      if (this.o.fragment) for (let i = 0; i < f.length; i += 7) sock.write(f.subarray(i, i + 7));
      else sock.write(f);
    };
    sock.on('data', (c) => {
      rx = Buffer.concat([rx, c]);
      while (rx.length >= 8) {
        const len = rx.readUInt32LE(4);
        if (rx.length < 8 + len) return;
        const body = rx.subarray(8, 8 + len);
        rx = rx.subarray(8 + len);
        const cmd = body.readUInt16LE(0);
        const reply = body.readUInt16LE(6);
        const data = body.subarray(8);
        this.commands.push(cmd);
        if (cmd === CMD.CONNECT) {
          send(this.o.commKey ? CMD.ACK_UNAUTH : CMD.ACK_OK, reply);
          continue;
        }
        if (cmd === CMD.AUTH) {
          authed = data.equals(makeCommKey(this.o.commKey ?? 0, session));
          send(authed ? CMD.ACK_OK : CMD.ACK_UNAUTH, reply);
          continue;
        }
        if (!authed) {
          send(CMD.ACK_UNAUTH, reply);
          continue;
        }
        switch (cmd) {
          case CMD.EXIT:
            send(CMD.ACK_OK, reply);
            sock.end();
            return;
          case CMD.GET_FREE_SIZES: {
            const d = Buffer.alloc(92);
            d.writeInt32LE(this.users.size, 16);
            d.writeInt32LE(this.users.size, 24);
            d.writeInt32LE(this.punches.length, 32);
            d.writeInt32LE(100000, 64);
            d.writeInt32LE(this.users.size, 80);
            send(CMD.ACK_OK, reply, d);
            break;
          }
          case CMD.OPTIONS_RRQ: {
            const name = data.toString('latin1').replace(/\0.*$/, '');
            const v = name === '~SerialNumber' ? this.o.serial ?? 'FAKE123456' : name === '~DeviceName' ? 'uFace800 Plus' : name === '~Platform' ? 'ZEM600_TFT' : null;
            if (v) send(CMD.ACK_OK, reply, Buffer.from(`${name}=${v}\0`, 'latin1'));
            else send(CMD.ACK_ERROR, reply);
            break;
          }
          case CMD.GET_VERSION:
            send(CMD.ACK_OK, reply, Buffer.from('Ver 6.60 Apr 28 2017\0', 'latin1'));
            break;
          case CMD.GET_TIME: {
            const d = Buffer.alloc(4);
            d.writeUInt32LE(encodeZkTime(new Date(Date.now() + this.clockOffsetMs)), 0);
            send(CMD.ACK_OK, reply, d);
            break;
          }
          case CMD.SET_TIME:
            this.clockOffsetMs = 0;
            send(CMD.ACK_OK, reply);
            break;
          case CMD.DATA_WRRQ: {
            const what = data.readInt16LE(1);
            const table = what === CMD.ATTLOG_RRQ ? this.attlog() : this.userTable();
            if (table.length <= 1024) {
              send(CMD.DATA, reply, table);
            } else {
              pending = table;
              const d = Buffer.alloc(9);
              d.writeUInt32LE(table.length, 1);
              send(CMD.PREPARE_DATA, reply, d);
            }
            break;
          }
          case CMD.DATA_RDY: {
            const start = data.readInt32LE(0);
            const size = data.readInt32LE(4);
            const part = (pending ?? Buffer.alloc(0)).subarray(start, start + size);
            const d = Buffer.alloc(8);
            d.writeUInt32LE(part.length, 0);
            send(CMD.PREPARE_DATA, reply, d);
            send(CMD.DATA, reply, part);
            send(CMD.ACK_OK, reply);
            break;
          }
          case CMD.FREE_DATA:
            pending = null;
            send(CMD.ACK_OK, reply);
            break;
          case CMD.USER_WRQ: {
            const raw = Buffer.alloc(4 + 72);
            raw.writeUInt32LE(72, 0);
            data.copy(raw, 4);
            const [u] = parseUsers(raw, 1);
            this.users.set(u.uid, u);
            send(CMD.ACK_OK, reply);
            break;
          }
          case CMD.DELETE_USER:
            send(this.users.delete(data.readUInt16LE(0)) ? CMD.ACK_OK : CMD.ACK_ERROR, reply);
            break;
          case CMD.DELETE_USERTEMP:
            send(CMD.ACK_ERROR, reply); // no fingerprint in that finger slot
            break;
          default:
            send(CMD.ACK_OK, reply);
        }
      }
    });
  }

  private userTable() {
    const users = [...this.users.values()];
    const b = Buffer.alloc(4 + users.length * 72);
    b.writeUInt32LE(users.length * 72, 0);
    users.forEach((u, i) => packUser72(u).copy(b, 4 + i * 72));
    return b;
  }

  private attlog() {
    const b = Buffer.alloc(4 + this.punches.length * 40);
    b.writeUInt32LE(this.punches.length * 40, 0);
    this.punches.forEach((p, i) => {
      const o = 4 + i * 40;
      b.writeUInt16LE(i + 1, o);
      b.write(p.userId, o + 2, 'latin1');
      b.writeUInt8(1, o + 26); // verified by fingerprint
      b.writeUInt32LE(encodeZkTime(p.time), o + 27);
      b.writeUInt8(i % 2, o + 31);
    });
    return b;
  }
}
