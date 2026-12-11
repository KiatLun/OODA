import { BadRequestException, Injectable } from '@nestjs/common'
import { CAPABILITIES_CSV, CSV_FILES, ENTITIES_CSV } from './csv-files'
import { ImportError } from './import-error'
import { CsvImportRepository, ImportRows, ImportSummary } from './csv-import.repository'
import { readCsv } from './read-csv'
import { validateCapabilityRows, validateEntityRows } from './validate-rows'

/** Uploaded file contents, keyed by upload field. */
export type CsvUploads = Partial<Record<string, Buffer>>

/** The body of a rejected upload. */
export class CsvImportRejected extends BadRequestException {
  constructor(errors: ImportError[]) {
    super({
      statusCode: 400,
      error: 'Bad Request',
      message: 'The CSV import was rejected and nothing was written',
      errors,
    })
  }
}

/**
 * Imports Entities and Capabilities from CSV. Every file is parsed and
 * checked first; if any row is bad, nothing is written.
 */
@Injectable()
export class CsvImportService {
  constructor(private readonly repository: CsvImportRepository) {}

  async import(uploads: CsvUploads): Promise<ImportSummary> {
    if (!CSV_FILES.some((file) => uploads[file.field])) {
      throw new BadRequestException(
        `Upload at least one file, in the fields: ${CSV_FILES.map((f) => f.field).join(', ')}`
      )
    }

    const errors: ImportError[] = []
    const rows: ImportRows = {}

    const entities = uploads[ENTITIES_CSV.field]
    if (entities) {
      const read = readCsv(ENTITIES_CSV, entities)
      const checked = validateEntityRows(read.rows)
      errors.push(...read.errors, ...checked.errors)
      rows.entities = checked.rows
    }

    const capabilities = uploads[CAPABILITIES_CSV.field]
    if (capabilities) {
      const read = readCsv(CAPABILITIES_CSV, capabilities)
      const checked = validateCapabilityRows(read.rows)
      errors.push(...read.errors, ...checked.errors)
      rows.capabilities = checked.rows
    }

    if (errors.length) throw new CsvImportRejected(errors)
    return this.repository.import(rows)
  }
}
