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
  const text = Buffer.from(content.toString('utf8').replace(/^\uFEFF/, ''))
  let records: ParsedRecord[]
  try {
    records = parse(text, {
      info: true,
      raw: true,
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
  for (const parsed of dataRows) {
    const { record } = parsed
    const line = startLine(text, parsed)
    if (record.length !== headerNames.length) {
      errors.push({
        file: file.fileName,
        line,
        message: `Expected ${headerNames.length} values, got ${record.length}`,
      })
      continue
    }
    const values = Object.fromEntries(
      headerNames.map((name, i) => [name, record[i].trim()])
    ) as Record<ColumnOf<F>, string>
    rows.push({ line, values })
  }
  return { rows, errors }
}

interface ParsedRecord {
  record: string[]
  /** The record's source text; may start with skipped blank lines. */
  raw: string
  /** Bytes read up to the end of the record. */
  info: { bytes: number }
}

const LINE_BREAK = /\r\n|\r|\n/g

/**
 * The line a record starts on, counting the header as line 1. Worked out
 * from the text before it, because a quoted value can span several lines
 * and csv-parse only tracks where records end.
 */
function startLine(text: Buffer, { raw, info }: ParsedRecord): number {
  const start = info.bytes - Buffer.byteLength(raw)
  const before = text.subarray(0, start).toString('utf8')
  const skippedBlankLines = raw.match(/^[\r\n]*/)?.[0] ?? ''
  return 1 + countLineBreaks(before) + countLineBreaks(skippedBlankLines)
}

function countLineBreaks(value: string): number {
  return value.match(LINE_BREAK)?.length ?? 0
}

function header(file: CsvFile): string {
  return file.columns.join(',')
}

function fileError(file: CsvFile, message: string): ImportError {
  return { file: file.fileName, message }
}
