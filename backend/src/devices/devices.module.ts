import { Logger, Module } from '@nestjs/common';
import { DevicesController } from './devices.controller';
import { DevicesService } from './devices.service';
import { ZKTECO_CLIENT, ZktecoClient } from './zkteco/zkteco-client';
import { MockZktecoClient } from './zkteco/mock-zkteco.client';
import { RealZktecoClient } from './zkteco/real-zkteco.client';

/**
 * DEVICE_MODE=real (default) talks to the ZKTeco terminals on the network.
 * DEVICE_MODE=mock is an explicit opt-in for demos and automated tests only.
 */
export function createZktecoClient(): ZktecoClient {
  const logger = new Logger('DevicesModule');
  const mode = (process.env.DEVICE_MODE ?? 'real').trim().toLowerCase() || 'real';
  if (mode === 'mock') {
    logger.warn('DEVICE_MODE=mock: using the TEST terminal. No data is read from real hardware.');
    return new MockZktecoClient();
  }
  if (mode !== 'real') logger.warn(`Unknown DEVICE_MODE "${mode}", using real devices`);
  const timeout = Number(process.env.DEVICE_TIMEOUT_MS);
  const key = Number(process.env.DEVICE_COMM_KEY);
  return new RealZktecoClient(
    Number.isFinite(timeout) && timeout >= 1000 ? timeout : 10000,
    Number.isInteger(key) && key > 0 ? key : 0,
  );
}

@Module({
  controllers: [DevicesController],
  providers: [DevicesService, { provide: ZKTECO_CLIENT, useFactory: createZktecoClient }],
  exports: [DevicesService],
})
export class DevicesModule {}
