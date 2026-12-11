import { BadRequestException, Injectable } from '@nestjs/common'
import { NeogmaService } from '@neogma/nest'
import type { Runnable } from 'neogma'
import { CapabilityRepository } from '../capabilities/capability.repository'
import { retryOnWriteConflict } from '../database/next-id'
import { UpsertCounts } from '../database/upsert-batches'
import { EntityRepository } from '../entities/entity.repository'
import { EntityCapabilityRepository } from '../entity-capabilities/entity-capability.repository'
import { SubordinationRepository, SuperiorLink } from '../subordination/subordination.repository'
import {
  CAPABILITIES_CSV,
  CSV_FILES,
  CsvFile,
  ENTITIES_CSV,
  ENTITY_CAPABILITIES_CSV,
  RELATIONSHIPS_CSV,
} from './csv-files'
import { ImportError } from './import-error'
import { CsvRow, readCsv } from './read-csv'
import {
  Lined,
  validateCapabilityRows,
  validateEntityCapabilityRows,
  validateEntityRows,
  validateRelationshipRows,
  Validated,
} from './validate-rows'

/** Uploaded file contents, keyed by upload field. */
export type CsvUploads = Partial<Record<string, Buffer>>

/** Counts for each uploaded file, keyed by upload field. */
export type ImportSummary = Partial<Record<string, UpsertCounts>>

/** Node kinds a row can refer to by ID. */
const ID_KINDS = ['Entity', 'Capability'] as const
type IdKind = (typeof ID_KINDS)[number]

/** A column that must name a node in the graph or one added by the same upload. */
interface Reference<Row> {
  column: string
  kind: IdKind
  idOf(row: Row): string
}

/** How one CSV file is checked and written. */
interface ImportStep<F extends CsvFile = CsvFile, Row = unknown> {
  file: F
  validate(rows: CsvRow<F>[]): Validated<Row>
  /** The nodes this file adds, which later files may refer to. */
  provides?: { kind: IdKind; idOf(row: Row): string }
  references?: Reference<Row>[]
  /** May throw CsvImportRejected for problems only the written graph shows; everything then rolls back. */
  write(rows: Row[], tx: Runnable): Promise<UpsertCounts>
}

/** A file that passed its checks, ready to write. */
interface CheckedFile {
  step: ImportStep
  /** Empty if the file had errors. */
  rows: unknown[]
  hasErrors: boolean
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
 * transaction, in a fixed order, through the repositories that own the data,
 * so a row can refer to IDs added earlier in the same upload. Problems only
 * the graph can show (unknown IDs, loops of superiors) roll everything back.
 */
@Injectable()
export class CsvImportService {
  /** In the order they are written. */
  private readonly steps: ImportStep[]
  private readonly findMissing: Record<IdKind, (ids: string[], tx?: Runnable) => Promise<string[]>>

  constructor(
    entities: EntityRepository,
    capabilities: CapabilityRepository,
    subordination: SubordinationRepository,
    entityCapabilities: EntityCapabilityRepository,
    private readonly neogmaService: NeogmaService
  ) {
    this.findMissing = {
      Entity: (ids, tx) => entities.findMissingIds(ids, tx),
      Capability: (ids, tx) => capabilities.findMissingIds(ids, tx),
    }

    this.steps = [
      step({
        file: ENTITIES_CSV,
        validate: validateEntityRows,
        provides: { kind: 'Entity', idOf: (entity) => entity.entityId },
        write: (rows, tx) => entities.upsertMany(rows, tx),
      }),
      step({
        file: CAPABILITIES_CSV,
        validate: validateCapabilityRows,
        provides: { kind: 'Capability', idOf: (capability) => capability.capabilityId },
        write: (rows, tx) => capabilities.upsertMany(rows, tx),
      }),
      step({
        file: RELATIONSHIPS_CSV,
        validate: validateRelationshipRows,
        references: [
          { column: 'sourceEntityId', kind: 'Entity', idOf: (link) => link.entityId },
          { column: 'targetEntityId', kind: 'Entity', idOf: (link) => link.superiorId },
        ],
        write: async (links, tx) => {
          const { counts, entitiesInLoops } = await subordination.setSuperiors(links, tx)
          if (entitiesInLoops.length) throw loopsRejected(links, entitiesInLoops)
          return counts
        },
      }),
      step({
        file: ENTITY_CAPABILITIES_CSV,
        validate: validateEntityCapabilityRows,
        references: [
          { column: 'entityId', kind: 'Entity', idOf: (link) => link.entityId },
          { column: 'capabilityId', kind: 'Capability', idOf: (link) => link.capabilityId },
        ],
        write: (links, tx) => entityCapabilities.addMany(links, tx),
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
      const fileErrors = [...read.errors, ...valid.errors]
      errors.push(...fileErrors)
      return { step, rows: valid.rows, hasErrors: fileErrors.length > 0 }
    })
    if (errors.length) {
      // Also report unknown IDs in the rows that were fine, so one upload shows every problem.
      errors.push(...(await this.unknownReferences(checked)))
      throw new CsvImportRejected(errors)
    }

    return retryOnWriteConflict(() =>
      this.neogmaService.neogma.getTransaction(null, async (tx) => {
        const unknown = await this.unknownReferences(checked, tx)
        if (unknown.length) throw new CsvImportRejected(unknown)
        const summary: ImportSummary = {}
        for (const { step, rows } of checked) {
          summary[step.file.field] = await step.write(rows, tx)
        }
        return summary
      })
    )
  }

  /**
   * Every row in every file that names an ID neither the graph nor an
   * earlier file in the upload has, by file and line.
   */
  private async unknownReferences(checked: CheckedFile[], tx?: Runnable): Promise<ImportError[]> {
    const missing = new Map<IdKind, Set<string>>()
    for (const kind of ID_KINDS) {
      // A file that would add these IDs was rejected, so we can't tell which are unknown.
      if (checked.some(({ step, hasErrors }) => hasErrors && step.provides?.kind === kind)) continue
      const uploaded = new Set(
        checked.flatMap(({ step, rows }) =>
          step.provides?.kind === kind ? rows.map(step.provides.idOf) : []
        )
      )
      const wanted = new Set(
        checked.flatMap(({ step, rows }) =>
          (step.references ?? [])
            .filter((reference) => reference.kind === kind)
            .flatMap((reference) => rows.map(reference.idOf))
        )
      )
      const notUploaded = [...wanted].filter((id) => !uploaded.has(id))
      missing.set(kind, new Set(await this.findMissing[kind](notUploaded, tx)))
    }

    return checked.flatMap(({ step, rows }) =>
      (step.references ?? [])
        .flatMap(({ column, kind, idOf }) =>
          (rows as Lined<object>[])
            .filter((row) => missing.get(kind)?.has(idOf(row)))
            .map((row) => ({
              file: step.file.fileName,
              line: row.line,
              message: `${column} ${idOf(row)}: no ${kind} has this ID`,
            }))
        )
        .sort((a, b) => a.line - b.line)
    )
  }
}

/** Type-checks a step against its file's columns and row type. */
function step<F extends CsvFile, Row>(definition: ImportStep<F, Row>): ImportStep {
  return definition as unknown as ImportStep
}

function loopsRejected(links: Lined<SuperiorLink>[], entitiesInLoops: string[]) {
  const inLoops = new Set(entitiesInLoops)
  return new CsvImportRejected(
    links
      .filter((link) => inLoops.has(link.entityId))
      .map((link) => ({
        file: RELATIONSHIPS_CSV.fileName,
        line: link.line,
        message: `Placing ${link.entityId} under ${link.superiorId} creates a loop of superiors`,
      }))
  )
}
