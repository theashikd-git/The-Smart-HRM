import { Logger, Module } from '@nestjs/common';
import { DevicesController } from './devices.controller';
import { DevicesService } from './devices.service';
import { ZKTECO_CLIENT, ZktecoClient } from './zkteco/zkteco-client';
import { MockZktecoClient } from './zkteco/mock-zkteco.client';
import { NodeZklibClient } from './zkteco/node-zklib.client';

/** DEVICE_MODE=mock (default) or DEVICE_MODE=real. */
export function createZktecoClient(): ZktecoClient {
  const mode = (process.env.DEVICE_MODE ?? 'mock').trim().toLowerCase();
  if (mode === 'real') {
    return new NodeZklibClient(Number(process.env.DEVICE_TIMEOUT_MS ?? 10000));
  }
  if (mode !== 'mock') {
    new Logger('DevicesModule').warn(`Unknown DEVICE_MODE "${mode}", using mock mode`);
  }
  return new MockZktecoClient();
}

@Module({
  controllers: [DevicesController],
  providers: [DevicesService, { provide: ZKTECO_CLIENT, useFactory: createZktecoClient }],
  exports: [DevicesService],
})
export class DevicesModule {}
