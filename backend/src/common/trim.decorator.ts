import { Transform } from 'class-transformer'

/** Trims string values before validation, matching the manual ingestion script. */
export function Trim(): PropertyDecorator {
  return Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
}
