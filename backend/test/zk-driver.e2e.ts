import * as net from 'net';
import { strict as assert } from 'assert';
import { RealZktecoClient } from '../src/devices/zkteco/real-zkteco.client';
import { DeviceError, makeCommKey, zkChecksum, buildFrame } from '../src/devices/zkteco/zk-protocol';
import { normalizeDeviceUserId } from '../src/devices/zkteco/zkteco-client';
import { FakeTerminal } from './zk-fake-terminal';

// Real ZKTeco driver checks against a simulated terminal on localhost. No hardware, no database.
let n = 0;
const check = (name: string, cond: boolean) => { assert.ok(cond, name); console.log('ok -', name); n++; };
const fails = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return e as DeviceError; } };

async function main() {
  // protocol helpers match the pyzk reference values
  check('checksum matches the pyzk algorithm', zkChecksum(Buffer.from([0xe8, 0x03, 0, 0, 0, 0, 0xfe, 0xff])) === 0xfc17);
  const connectFrame = buildFrame(1000, 0, 65534);
  check('connect frame matches pyzk bytes', connectFrame.toString('hex') === '5050827d08000000e80317fc00000000');
  // key 0, session 0: bytes Z K S O, swapped to S O Z K, xor 50 except the 3rd byte, which is 50
  check('comm key scrambling matches pyzk', makeCommKey(0, 0).equals(Buffer.from([0x53 ^ 50, 0x4f ^ 50, 50, 0x4b ^ 50])));
  check('leading zeros ignored when matching IDs', normalizeDeviceUserId('001') === '1' && normalizeDeviceUserId(' 0 ') === '0' && normalizeDeviceUserId('A01') === 'A01');

  const day = new Date();
  day.setHours(8, 0, 0, 0);
  const punches = Array.from({ length: 2100 }, (_, i) => ({ userId: i % 3 === 0 ? '1' : i % 3 === 1 ? '002' : '77', time: new Date(day.getTime() - (2100 - i) * 600_000) }));
  const fake = new FakeTerminal({
    users: [
      { uid: 1, userId: '1', name: 'Device Admin', privilege: 14, password: '1234', cardNo: 555 },
      { uid: 2, userId: '002', name: 'Old Name', privilege: 0 },
    ],
    punches,
    fragment: true,
  });
  const port = await fake.start();
  const t = { ip: '127.0.0.1', port };
  const zk = new RealZktecoClient(3000);

  const info = await zk.getInfo(t);
  check('getInfo reads serial, model, firmware', info.serialNumber === 'FAKE123456' && info.deviceModel === 'uFace800 Plus' && info.firmware?.startsWith('Ver 6.60') === true);
  check('getInfo reads counts', info.userCount === 2 && info.logCount === 2100 && info.logCapacity === 100000);
  check('getInfo reads the device clock', !!info.deviceTime && Math.abs(new Date(info.deviceTime).getTime() - Date.now() - 180_000) < 5000);

  const got = await zk.getPunches(t);
  check('2100 punches read through chunked transfer (2 chunks, fragmented TCP)', got.length === 2100);
  check('punch user IDs and times decoded', got[0].deviceUserId === '1' && got[0].punchTime.getTime() === punches[0].time.getTime() && got[2099].punchTime.getTime() === punches[2099].time.getTime());

  const users = await zk.getUsers(t);
  check('users read', users.length === 2 && users[0].name === 'Device Admin' && users[0].privilege === 14 && users[1].userId === '002');

  const up = await zk.upsertUsers(t, [
    { userId: '001', name: 'Dr. Rahman', cardNo: 0 },
    { userId: '002', name: 'Nurse Akter' },
    { userId: '003', name: 'New Person' },
  ]);
  check('upsert: 2 updated, 1 added', up.updated === 2 && up.created === 1);
  const after = [...fake.users.values()];
  const admin = fake.users.get(1)!;
  check('existing slot reused for "1" = "001", admin rights, password and card kept', admin.userId === '001' && admin.name === 'Dr. Rahman' && admin.privilege === 14 && admin.password === '1234' && admin.cardNo === 555);
  check('new user gets next free slot', after.find((u) => u.userId === '003')?.uid === 3);

  const moved = await zk.upsertUsers(t, [{ userId: '010', name: 'New Person', previousUserId: '003' }]);
  check('changed Device User ID keeps the slot', moved.updated === 1 && fake.users.get(3)?.userId === '010' && fake.users.size === 3);

  check('delete by user ID', (await zk.deleteUser(t, '10')) === true && !fake.users.has(3));
  check('delete of unknown user returns false', (await zk.deleteUser(t, '999')) === false);
  await zk.clearTemplates(t, '002');
  check('clear templates tolerates empty finger slots', true);
  await zk.setTime(t, new Date());
  check('set time', fake.clockOffsetMs === 0);
  await zk.ping(t);
  check('every session ends with EXIT', fake.commands.filter((c) => c === 1001).length === fake.sessions);
  await fake.stop();

  // comm key
  const keyed = new FakeTerminal({ commKey: 12345, punches: punches.slice(0, 5) });
  const kp = await keyed.start();
  const noKey = await fails(new RealZktecoClient(3000).ping({ ip: '127.0.0.1', port: kp }));
  check('comm key required: clear message', noKey instanceof DeviceError && noKey.kind === 'auth' && /DEVICE_COMM_KEY/.test(noKey.message));
  const wrongKey = await fails(new RealZktecoClient(3000, 999).ping({ ip: '127.0.0.1', port: kp }));
  check('wrong comm key rejected', wrongKey instanceof DeviceError && wrongKey.kind === 'auth');
  check('right comm key works', (await new RealZktecoClient(3000, 12345).getPunches({ ip: '127.0.0.1', port: kp })).length === 5);
  await keyed.stop();

  // failures
  const closed = net.createServer();
  await new Promise<void>((r) => closed.listen(0, '127.0.0.1', () => r()));
  const closedPort = (closed.address() as net.AddressInfo).port;
  await new Promise<void>((r) => closed.close(() => r()));
  const refused = await fails(zk.ping({ ip: '127.0.0.1', port: closedPort }));
  check('wrong port: "refused" with port hint', refused instanceof DeviceError && refused.kind === 'refused' && /4370/.test(refused.message) && refused.isConnection);

  const silent = new FakeTerminal({ silent: true });
  const sp = await silent.start();
  const started = Date.now();
  const quiet = await fails(new RealZktecoClient(1500).ping({ ip: '127.0.0.1', port: sp }));
  check('no answer: timeout error within the limit', quiet instanceof DeviceError && quiet.kind === 'timeout' && Date.now() - started < 4000);
  await silent.stop().catch(() => undefined);

  const web = new FakeTerminal({ http: true });
  const wp = await web.start();
  const notZk = await fails(zk.ping({ ip: '127.0.0.1', port: wp }));
  check('something else on the port: "not a ZKTeco terminal"', notZk instanceof DeviceError && /not a ZKTeco terminal/.test(notZk.message));
  await web.stop();

  const t0 = Date.now();
  const unreachable = await fails(new RealZktecoClient(1500).ping({ ip: '10.255.255.1', port: 4370 }));
  check('unreachable IP fails within the timeout', unreachable instanceof DeviceError && unreachable.isConnection && Date.now() - t0 < 4000);

  console.log(`\n${n} checks passed`);
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
