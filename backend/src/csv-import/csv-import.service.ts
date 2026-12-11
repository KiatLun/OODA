import { BadRequestException, Injectable } from '@nestjs/common'
import { NeogmaService } from '@neogma/nest'
import type { Runnable } from 'neogma'
import { CapabilityRepository } from '../capabilities/capability.repository'
import { retryOnWriteConflict } from '../database/next-id'
import { UpsertCounts } from '../database/upsert-batches'
import { EntityRepository } from '../entities/entity.repository'
import { CAPABILITIES_CSV, CSV_FILES, CsvFile, ENTITIES_CSV } from './csv-files'
import { ImportError } from './import-error'
import { CsvRow, readCsv } from './read-csv'
import { validateCapabilityRows, validateEntityRows, Validated } from './validate-rows'

/** Uploaded file contents, keyed by upload field. */
export type CsvUploads = Partial<Record<string, Buffer>>

/** Counts for each uploaded file, keyed by upload field. */
export type ImportSummary = Partial<Record<string, UpsertCounts>>

/** How one CSV file is checked and written. */
interface ImportStep<F extends CsvFile = CsvFile, Row = unknown> {
  file: F
  validate(rows: CsvRow<F>[]): Validated<Row>
  write(rows: Row[], tx: Runnable): Promise<UpsertCounts>
}

/** A file that passed its checks, ready to write. */
interface CheckedFile {
  step: ImportStep
  rows: unknown[]
}

/** The body of a rejected upload. */
export class CsvImportRejected extends BadRequestException {
  constructor(errors: ImportError[]) {
    // Same shape as Nest's other 400 responses, plus the list of errors.
    super({
      statusCode: 400,
      error: 'Bad Request',
      message: 'The CSV import was rejected and nothing was written',
      errors,
    })
  }
}

/**
 * Imports CSV files. Every uploaded file is parsed and checked first; if any
 * row is bad, nothing is written. Otherwise all files are written in one
 * transaction, in a fixed order, through the repositories that own the data.
 */
@Injectable()
export class CsvImportService {
  /** In the order they are written. */
  private readonly steps: ImportStep[]

  constructor(
    entities: EntityRepository,
    capabilities: CapabilityRepository,
    private readonly neogmaService: NeogmaService
  ) {
    this.steps = [
      step({
        file: ENTITIES_CSV,
        validate: validateEntityRows,
        write: (rows, tx) => entities.upsertMany(rows, tx),
      }),
      step({
        file: CAPABILITIES_CSV,
        validate: validateCapabilityRows,
        write: (rows, tx) => capabilities.upsertMany(rows, tx),
      }),
    ]
  }

  async import(uploads: CsvUploads): Promise<ImportSummary> {
    const uploaded = this.steps.filter(({ file }) => uploads[file.field])
    if (!uploaded.length) {
      throw new BadRequestException(
        `Upload at least one file, in the fields: ${CSV_FILES.map((f) => f.field).join(', ')}`
      )
    }

    const errors: ImportError[] = []
    const checked: CheckedFile[] = uploaded.map((step) => {
      const read = readCsv(step.file, uploads[step.file.field] as Buffer)
      const valid = step.validate(read.rows)
      errors.push(...read.errors, ...valid.errors)
      return { step, rows: valid.rows }
    })
    if (errors.length) throw new CsvImportRejected(errors)

    return retryOnWriteConflict(() =>
      this.neogmaService.neogma.getTransaction(null, async (tx) => {
        const summary: ImportSummary = {}
        for (const { step, rows } of checked) {
          summary[step.file.field] = await step.write(rows, tx)
        }
        return summary
      })
    )
  }
}

/** Type-checks a step against its file's columns and row type. */
function step<F extends CsvFile, Row>(definition: ImportStep<F, Row>): ImportStep {
  return definition as unknown as ImportStep
}
