import { IsYmd } from '../common/ymd';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { TrimOrNull } from '../common/transforms';

const DATE_MSG = 'Dates must be YYYY-MM-DD';

export class RosterQuery {
  @IsYmd({ strict: true }, { message: DATE_MSG }) from: string;
  @IsYmd({ strict: true }, { message: DATE_MSG }) to: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) departmentId?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) employeeId?: number;
}

export const ROSTER_ACTIONS = ['SHIFT', 'OFF', 'CLEAR'] as const;
export type RosterAction = (typeof ROSTER_ACTIONS)[number];

export class RosterChangeDto {
  @IsInt() @Min(1) employeeId: number;
  @IsYmd({ strict: true }, { message: DATE_MSG }) date: string;
  @IsIn(ROSTER_ACTIONS) action: RosterAction;
  /** Needed when action is SHIFT. */
  @IsOptional() @IsInt() @Min(1) shiftId?: number;
}

export class SaveRosterDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(5000) @ValidateNested({ each: true }) @Type(() => RosterChangeDto) changes: RosterChangeDto[];
  /** Needed when any change is on a past date. */
  @IsOptional() @TrimOrNull() @IsString() @MaxLength(300) reason?: string | null;
}

export class DecisionItemDto {
  @IsInt() @Min(1) id: number;
  /** The row's updatedAt as the approver saw it; a row changed since then is left alone. */
  @IsOptional() @IsISO8601() at?: string;
}

export class DecideRosterDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => DecisionItemDto) items: DecisionItemDto[];
  @IsBoolean() approve: boolean;
  @IsOptional() @TrimOrNull() @IsString() @MaxLength(300) note?: string | null;
}

export class ApprovalsQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) departmentId?: number;
}
