/**
 * Superseded: the real driver is now RealZktecoClient (real-zkteco.client.ts),
 * a small TCP implementation of the ZKTeco protocol with strict timeouts,
 * comm-key support and readable errors. This file only keeps old imports working.
 */
export { RealZktecoClient as NodeZklibClient, packUser72 } from './real-zkteco.client';
export { encodeZkTime, decodeZkTime, errMessage } from './zk-protocol';
