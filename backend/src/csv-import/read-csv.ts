import { parse } from 'csv-parse/sync'
import { ColumnOf, CsvFile } from './csv-files'
import { ImportError } from './import-error'

export interface CsvRow<F extends CsvFile> {
  /** The line the row starts on, counting the header as line 1. */
  line: number
  /** Every column's value, trimmed. */
  values: Record<ColumnOf<F>, string>
}

export interface CsvReadResult<F extends CsvFile> {
  rows: CsvRow<F>[]
  errors: ImportError[]
}

/**
 * Parses an uploaded CSV file. The header must name exactly the file's
 * columns, in any order. Values are trimmed, like the manual ingestion
 * script does, and blank lines are skipped.
 */
export function readCsv<F extends CsvFile>(file: F, content: Buffer): CsvReadResult<F> {
  let records: { record: string[]; info: { lines: number } }[]
  try {
    records = parse(content, {
      bom: true,
      info: true,
      relax_column_count: true,
      skip_empty_lines: true,
    })
  } catch (error) {
    const line = (error as { lines?: number }).lines
    return { rows: [], errors: [{ file: file.fileName, line, message: (error as Error).message }] }
  }

  if (!records.length) {
    return {
      rows: [],
      errors: [fileError(file, `The file is empty; expected the header ${header(file)}`)],
    }
  }

  const [{ record: headerRow }, ...dataRows] = records
  const headerNames = headerRow.map((name) => name.trim())
  const missing = file.columns.filter((column) => !headerNames.includes(column))
  const unexpected = headerNames.filter(
    (name) => !(file.columns as readonly string[]).includes(name)
  )
  if (missing.length || unexpected.length || headerNames.length !== file.columns.length) {
    return {
      rows: [],
      errors: [
        {
          file: file.fileName,
          line: 1,
          message: `The header must be ${header(file)}, got ${headerNames.join(',')}`,
        },
      ],
    }
  }

  const rows: CsvRow<F>[] = []
  const errors: ImportError[] = []
  for (const { record, info } of dataRows) {
    if (record.length !== headerNames.length) {
      errors.push({
        file: file.fileName,
        line: info.lines,
        message: `Expected ${headerNames.length} values, got ${record.length}`,
      })
      continue
    }
    const values = Object.fromEntries(
      headerNames.map((name, i) => [name, record[i].trim()])
    ) as Record<ColumnOf<F>, string>
    rows.push({ line: info.lines, values })
  }
  return { rows, errors }
}

function header(file: CsvFile): string {
  return file.columns.join(',')
}

function fileError(file: CsvFile, message: string): ImportError {
  return { file: file.fileName, message }
}
