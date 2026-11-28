/**
 * ZKTeco terminals accept one session at a time, so commands for the same
 * device run one after another. Different devices run in parallel.
 */
export class DeviceQueue {
  private tails = new Map<number, Promise<unknown>>();

  run<T>(deviceId: number, job: () => Promise<T>): Promise<T> {
    const prev = this.tails.get(deviceId) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(job);
    const tail = next.catch(() => undefined);
    this.tails.set(deviceId, tail);
    tail.then(() => {
      if (this.tails.get(deviceId) === tail) this.tails.delete(deviceId);
    });
    return next;
  }

  isBusy(deviceId: number) {
    return this.tails.has(deviceId);
  }
}
