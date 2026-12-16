import { IsYmd } from '../common/ymd';
import { PolicyKind, ResetMode, WindowUnit } from '@prisma/client';
import { ArrayUnique, IsArray, IsBoolean, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { CleanName } from '../common/transforms';

const DATE_MSG = 'Dates must be YYYY-MM-DD';

class PolicyFields {
  @IsOptional() @IsEnum(WindowUnit) windowUnit?: WindowUnit;
  @IsOptional() @IsInt() @Min(1) @Max(366) windowLength?: number;
  @IsOptional() @IsInt() @Min(0) @Max(31) freeCount?: number;
  @IsOptional() @IsInt() @Min(1) @Max(31) perAbsent?: number;
  @IsOptional() @IsEnum(ResetMode) resetMode?: ResetMode;
  @IsOptional() @IsInt() @Min(1) @Max(366) resetDays?: number | null;
  @IsOptional() @IsBoolean() appliesToAll?: boolean;
  @IsOptional() @IsArray() @ArrayUnique() @IsInt({ each: true }) departmentIds?: number[];
  @IsOptional() @IsArray() @ArrayUnique() @IsInt({ each: true }) designationIds?: number[];
  @IsOptional() @IsArray() @ArrayUnique() @IsInt({ each: true }) employeeIds?: number[];
  @IsOptional() @IsArray() @ArrayUnique() @IsInt({ each: true }) exceptEmployeeIds?: number[];
}

export class CreatePolicyDto extends PolicyFields {
  @CleanName() @IsString() @IsNotEmpty() @MaxLength(100) name: string;
  @IsEnum(PolicyKind) kind: PolicyKind;
  @IsYmd({ strict: true }, { message: DATE_MSG }) effectiveFrom: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdatePolicyDto extends PolicyFields {
  @IsOptional() @CleanName() @IsString() @IsNotEmpty() @MaxLength(100) name?: string;
  /** Only while the policy has not caused any absent day yet. */
  @IsOptional() @IsYmd({ strict: true }, { message: DATE_MSG }) effectiveFrom?: string;
  /** Needed when the rules change after the policy already counted arrivals: the new version starts on this date. */
  @IsOptional() @IsYmd({ strict: true }, { message: DATE_MSG }) newVersionFrom?: string;
}
