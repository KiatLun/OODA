import { Capability } from '../capabilities/capability'
import {
  CAPABILITY_NAME_MAX_LENGTH,
  CATEGORY_NAME_MAX_LENGTH,
} from '../capabilities/capability.nodes'
import { displayCategoryName } from '../capabilities/category-name'
import { Entity } from '../entities/entity'
import { ENTITY_NAME_MAX_LENGTH } from '../entities/entity.node'
import { CAPABILITIES_CSV, CsvFile, ENTITIES_CSV } from './csv-files'
import { ImportError } from './import-error'
import { CsvRow } from './read-csv'

/** IDs in files aren't generated, so they get a generous limit of their own. */
const MAX_ID_LENGTH = 100

export interface Validated<Row> {
  rows: Row[]
  errors: ImportError[]
}

export function validateEntityRows(rows: CsvRow<typeof ENTITIES_CSV>[]): Validated<Entity> {
  const check = new RowChecker(ENTITIES_CSV)
  for (const { line, values } of rows) {
    check.required(line, 'entityId', values.entityId, MAX_ID_LENGTH)
    check.required(line, 'name', values.name, ENTITY_NAME_MAX_LENGTH)
    check.unique(line, 'entityId', values.entityId)
  }
  return check.result(rows.map(({ values }) => ({ entityId: values.entityId, name: values.name })))
}

export function validateCapabilityRows(
  rows: CsvRow<typeof CAPABILITIES_CSV>[]
): Validated<Capability> {
  const check = new RowChecker(CAPABILITIES_CSV)
  for (const { line, values } of rows) {
    check.required(line, 'capabilityId', values.capabilityId, MAX_ID_LENGTH)
    check.required(line, 'name', values.name, CAPABILITY_NAME_MAX_LENGTH)
    check.required(line, 'category', displayCategoryName(values.category), CATEGORY_NAME_MAX_LENGTH)
    check.unique(line, 'capabilityId', values.capabilityId)
  }
  return check.result(
    rows.map(({ values }) => ({
      capabilityId: values.capabilityId,
      name: values.name,
      category: displayCategoryName(values.category),
    }))
  )
}

/** Collects row errors for one file. */
class RowChecker {
  private readonly errors: ImportError[] = []
  private readonly firstLineOf = new Map<string, number>()

  constructor(private readonly file: CsvFile) {}

  required(line: number, column: string, value: string, maxLength: number): void {
    if (!value) this.error(line, `${column} is empty`)
    else if (value.length > maxLength) {
      this.error(line, `${column} is longer than ${maxLength} characters`)
    }
  }

  /** IDs must not repeat within the file, since two rows would fight over one node. */
  unique(line: number, column: string, value: string): void {
    if (!value) return
    const first = this.firstLineOf.get(value)
    if (first === undefined) this.firstLineOf.set(value, line)
    else this.error(line, `${column} ${value} is already on line ${first}`)
  }

  result<Row>(rows: Row[]): Validated<Row> {
    return { rows: this.errors.length ? [] : rows, errors: this.errors }
  }

  private error(line: number, message: string): void {
    this.errors.push({ file: this.file.fileName, line, message })
  }
}
