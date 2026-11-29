import 'dotenv/config';
import { RealZktecoClient } from '../src/devices/zkteco/real-zkteco.client';
import { errMessage } from '../src/devices/zkteco/zk-protocol';

/**
 * Talks to a real ZKTeco terminal directly, without the database or the API.
 *   npm run device:probe -- 192.168.1.201          (port 4370)
 *   npm run device:probe -- 192.168.1.201 4370
 * Read-only: it never changes anything on the device.
 */
async function main() {
  const [ip, portArg] = process.argv.slice(2);
  if (!ip) {
    console.log('Usage: npm run device:probe -- <device IP> [port, default 4370]');
    process.exit(2);
  }
  const target = { ip, port: Number(portArg) || 4370 };
  const zk = new RealZktecoClient(Number(process.env.DEVICE_TIMEOUT_MS) || 10000, Number(process.env.DEVICE_COMM_KEY) || 0);
  console.log(`Connecting to ${target.ip}:${target.port} ...`);
  const info = await zk.getInfo(target);
  console.log('Connected.');
  console.log(`  Model:      ${info.deviceModel ?? '-'}  ${info.platform ? `(${info.platform})` : ''}`);
  console.log(`  Serial:     ${info.serialNumber ?? '-'}`);
  console.log(`  Firmware:   ${info.firmware ?? '-'}`);
  console.log(`  Users:      ${info.userCount ?? '-'}   Fingerprints: ${info.fingerCount ?? '-'}   Faces: ${info.faceCount ?? '-'}`);
  console.log(`  Punches:    ${info.logCount ?? '-'} of ${info.logCapacity ?? '-'}`);
  console.log(`  Clock:      ${info.deviceTime ? new Date(info.deviceTime).toLocaleString() : '-'}   (this PC: ${new Date().toLocaleString()})`);
  const users = await zk.getUsers(target);
  console.log(`\nUsers on the device (${users.length}):`);
  users.slice(0, 20).forEach((u) => console.log(`  slot ${String(u.uid).padStart(4)}  ID ${u.userId.padEnd(10)} ${u.name}${u.privilege === 14 ? '  [admin]' : ''}`));
  if (users.length > 20) console.log(`  ... and ${users.length - 20} more`);
  const punches = await zk.getPunches(target);
  console.log(`\nPunches read: ${punches.length}. Latest 10:`);
  punches
    .sort((a, b) => b.punchTime.getTime() - a.punchTime.getTime())
    .slice(0, 10)
    .forEach((p) => console.log(`  ${p.punchTime.toLocaleString().padEnd(24)} user ID ${p.deviceUserId}`));
}

main().then(() => process.exit(0)).catch((e) => {
  console.error(`\nFAILED: ${errMessage(e)}`);
  process.exit(1);
});
