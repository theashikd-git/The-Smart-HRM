import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsIP, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateDeviceDto {
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(100)
  name: string;

  @Transform(trim) @IsIP(4, { message: 'ipAddress must be a valid IPv4 address, e.g. 192.168.1.201' })
  ipAddress: string;

  @IsOptional() @IsInt() @Min(1) @Max(65535)
  port?: number;

  @IsOptional() @Transform(trim) @IsString() @MaxLength(100)
  location?: string;

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}

export class UpdateDeviceDto {
  @IsOptional() @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(100)
  name?: string;

  @IsOptional() @Transform(trim) @IsIP(4, { message: 'ipAddress must be a valid IPv4 address, e.g. 192.168.1.201' })
  ipAddress?: string;

  @IsOptional() @IsInt() @Min(1) @Max(65535)
  port?: number;

  @IsOptional() @Transform(trim) @IsString() @MaxLength(100)
  location?: string;

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}

/** Import from Device: leave deviceUserIds out to import everyone not in HRM yet. */
export class ImportDeviceUsersDto {
  @IsOptional() @IsArray() @ArrayMaxSize(5000) @IsString({ each: true }) deviceUserIds?: string[];
}
