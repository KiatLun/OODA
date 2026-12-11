/** A CSV file the import accepts: the upload field it arrives in and its columns. */
export interface CsvFile<Column extends string = string> {
  /** The multipart field name, e.g. `entities`. */
  field: string
  /** The file name used in error messages, matching the manual ingestion script. */
  fileName: string
  columns: readonly Column[]
}

export const ENTITIES_CSV = {
  field: 'entities',
  fileName: 'entities.csv',
  columns: ['entityId', 'name'],
} as const satisfies CsvFile

export const CAPABILITIES_CSV = {
  field: 'capabilities',
  fileName: 'capabilities.csv',
  columns: ['capabilityId', 'name', 'category'],
} as const satisfies CsvFile

/** In the order they are imported. */
export const CSV_FILES: readonly CsvFile[] = [ENTITIES_CSV, CAPABILITIES_CSV]

export type ColumnOf<F extends CsvFile> = F['columns'][number]
