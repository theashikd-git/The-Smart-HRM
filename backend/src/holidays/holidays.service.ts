import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Holiday, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppEvents } from '../events/app-events';
import { diff } from '../common/prisma-errors';
import { CreateHolidayDto, UpdateHolidayDto } from './dto';

type Actor = { userId: number; ip?: string };
const DAY = 86_400_000;
const MAX_DAYS = 31;

/** 'YYYY-MM-DD' to a UTC midnight Date (how Prisma stores @db.Date). */
export const toDate = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00.000Z`);
export const ymd = (d: Date) => d.toISOString().slice(0, 10);

@Injectable()
export class HolidaysService {
  constructor(private prisma: PrismaService, private audit: AuditService, private events: AppEvents) {}

  /** Attendance re-processes the affected dates (past and today only). */
  private changed(...ranges: [Date, Date][]) {
    for (const [a, b] of ranges) this.events.emit('holidays.changed', { from: ymd(a), to: ymd(b) });
  }

  private shape(h: Holiday) {
    return { ...h, startDate: ymd(h.startDate), endDate: ymd(h.endDate), days: Math.round((+h.endDate - +h.startDate) / DAY) + 1 };
  }

  async list(year?: number) {
    const where: Prisma.HolidayWhereInput = year
      ? { startDate: { lte: toDate(`${year}-12-31`) }, endDate: { gte: toDate(`${year}-01-01`) } }
      : {};
    const rows = await this.prisma.holiday.findMany({ where, orderBy: [{ startDate: 'asc' }, { name: 'asc' }] });
    return rows.map((h) => this.shape(h));
  }

  /**
   * Every holiday date between two dates (inclusive), as 'YYYY-MM-DD' → holiday name.
   * Attendance and the dashboard use this to show Holiday instead of Absent.
   */
  async datesBetween(from: string, to: string): Promise<Map<string, string>> {
    const a = toDate(from), b = toDate(to);
    const rows = await this.prisma.holiday.findMany({ where: { startDate: { lte: b }, endDate: { gte: a } } });
    const out = new Map<string, string>();
    for (const h of rows) {
      for (let t = Math.max(+h.startDate, +a); t <= Math.min(+h.endDate, +b); t += DAY) out.set(ymd(new Date(t)), h.name);
    }
    return out;
  }

  private async get(id: number) {
    const h = await this.prisma.holiday.findUnique({ where: { id } });
    if (!h) throw new NotFoundException('Holiday not found');
    return h;
  }

  private async check(start: Date, end: Date, exceptId?: number) {
    if (end < start) throw new BadRequestException('The last day cannot be before the first day');
    if ((+end - +start) / DAY + 1 > MAX_DAYS) throw new BadRequestException(`A holiday can be at most ${MAX_DAYS} days long`);
    const clash = await this.prisma.holiday.findFirst({
      where: { startDate: { lte: end }, endDate: { gte: start }, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
    });
    if (clash) throw new ConflictException(`These dates overlap "${clash.name}" (${ymd(clash.startDate)}${+clash.endDate !== +clash.startDate ? ` to ${ymd(clash.endDate)}` : ''})`);
  }

  async create(dto: CreateHolidayDto, actor: Actor) {
    const startDate = toDate(dto.startDate);
    const endDate = toDate(dto.endDate ?? dto.startDate);
    await this.check(startDate, endDate);
    const h = await this.prisma.holiday.create({
      data: { name: dto.name, type: dto.type, startDate, endDate, description: dto.description ?? null },
    });
    this.changed([startDate, endDate]);
    await this.audit.log({ userId: actor.userId, action: 'HOLIDAY_CREATED', entity: 'Holiday', ip: actor.ip, details: { id: h.id, name: h.name, startDate: ymd(startDate), endDate: ymd(endDate), type: h.type } });
    return this.shape(h);
  }

  async update(id: number, dto: UpdateHolidayDto, actor: Actor) {
    const before = await this.get(id);
    const startDate = dto.startDate ? toDate(dto.startDate) : before.startDate;
    // Moving only the first day of a one-day holiday moves the whole holiday.
    const oneDay = +before.startDate === +before.endDate;
    const endDate = dto.endDate ? toDate(dto.endDate) : dto.startDate && oneDay ? startDate : before.endDate;
    await this.check(startDate, endDate, id);
    const after = await this.prisma.holiday.update({
      where: { id },
      data: { name: dto.name, type: dto.type, startDate, endDate, description: dto.description },
    });
    this.changed([before.startDate, before.endDate], [startDate, endDate]);
    const changes = diff(before, after, ['name', 'type', 'startDate', 'endDate', 'description']);
    await this.audit.log({ userId: actor.userId, action: 'HOLIDAY_UPDATED', entity: 'Holiday', ip: actor.ip, details: { id, changes } as Prisma.InputJsonValue });
    return this.shape(after);
  }

  async remove(id: number, actor: Actor) {
    const h = await this.get(id);
    await this.prisma.holiday.delete({ where: { id } });
    this.changed([h.startDate, h.endDate]);
    await this.audit.log({ userId: actor.userId, action: 'HOLIDAY_DELETED', entity: 'Holiday', ip: actor.ip, details: { id, name: h.name, startDate: ymd(h.startDate), endDate: ymd(h.endDate) } });
    return { message: `Holiday "${h.name}" deleted` };
  }
}
