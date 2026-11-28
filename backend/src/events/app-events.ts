import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { EventEmitter } from 'events';

export interface PunchesAddedEvent { punches: { userId: number | null; punchTime: Date }[] }
export interface DatesChangedEvent { from: string; to: string }
export interface LeaveChangedEvent { employeeId: number; from: string; to: string }
export interface RosterChangedEvent { employeeIds: number[]; from: string; to: string }

/**
 * Small in-process event bus, so modules can react to each other without import cycles
 * (devices -> attendance when punches arrive, holidays -> attendance when dates change).
 * A failing listener is logged and never breaks the code that emitted the event.
 */
@Injectable()
export class AppEvents {
  private readonly bus = new EventEmitter();
  private readonly logger = new Logger('AppEvents');

  emit(name: 'punches.added', e: PunchesAddedEvent): void;
  emit(name: 'holidays.changed', e: DatesChangedEvent): void;
  emit(name: 'leave.changed', e: LeaveChangedEvent): void;
  emit(name: 'roster.changed', e: RosterChangedEvent): void;
  emit(name: string, e: unknown) {
    for (const fn of this.bus.listeners(name)) {
      Promise.resolve()
        .then(() => (fn as (x: unknown) => unknown)(e))
        .catch((err) => this.logger.warn(`${name} listener failed: ${err instanceof Error ? err.message : err}`));
    }
  }

  on(name: 'punches.added', fn: (e: PunchesAddedEvent) => unknown): void;
  on(name: 'holidays.changed', fn: (e: DatesChangedEvent) => unknown): void;
  on(name: 'leave.changed', fn: (e: LeaveChangedEvent) => unknown): void;
  on(name: 'roster.changed', fn: (e: RosterChangedEvent) => unknown): void;
  on(name: string, fn: (e: any) => unknown) {
    this.bus.on(name, fn);
  }
}

@Global()
@Module({ providers: [AppEvents], exports: [AppEvents] })
export class EventsModule {}
