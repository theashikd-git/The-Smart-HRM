import { applyDecorators } from '@nestjs/common';
import { IsISO8601, Matches, ValidationOptions } from 'class-validator';

/**
 * A calendar day written exactly as YYYY-MM-DD. IsISO8601 on its own also lets through
 * "2026-12", "20261201" or a full date-time, which then break date maths further on.
 */
export function IsYmd(_iso?: { strict?: boolean }, options?: ValidationOptions) {
  const opts = { message: 'Dates must be YYYY-MM-DD', ...options };
  return applyDecorators(IsISO8601({ strict: true }, opts), Matches(/^\d{4}-\d{2}-\d{2}$/, opts));
}
