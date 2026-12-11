import { Capability } from '../capabilities/capability'
import {
  CAPABILITY_NAME_MAX_LENGTH,
  CATEGORY_NAME_MAX_LENGTH,
} from '../capabilities/capability.nodes'
import { displayCategoryName } from '../capabilities/category-name'
import { Entity } from '../entities/entity'
import { ENTITY_NAME_MAX_LENGTH } from '../entities/entity.node'
import { CapabilityLink } from '../entity-capabilities/entity-capability.repository'
import { SuperiorLink } from '../subordination/subordination.repository'
import {
  CAPABILITIES_CSV,
  CsvFile,
  ENTITIES_CSV,
  ENTITY_CAPABILITIES_CSV,
  RELATIONSHIPS_CSV,
} from './csv-files'
import { ImportError } from './import-error'
import { CsvRow } from './read-csv'

/** IDs in files aren't generated, so they get a generous limit of their own. */
const MAX_ID_LENGTH = 100

/**
 * Relationship types the import accepts. Only the organisational structure
 * exists so far; an unknown type is rejected rather than created (ADR 0002).
 */
export const RELATIONSHIP_TYPES = ['SUBORDINATE_TO'] as const

/** A row that keeps its line number, for errors found while writing. */
export type Lined<Row> = Row & { line: number }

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

/**
 * Each row places an Entity under its superior. Repeating a row is harmless,
 * but placing one Entity under two different superiors is an error.
 */
export function validateRelationshipRows(
  rows: CsvRow<typeof RELATIONSHIPS_CSV>[]
): Validated<Lined<SuperiorLink>> {
  const check = new RowChecker(RELATIONSHIPS_CSV)
  const placed = new Map<string, Lined<SuperiorLink>>()
  for (const { line, values } of rows) {
    const { sourceEntityId: entityId, relationshipType, targetEntityId: superiorId } = values
    const filled = [
      check.required(line, 'sourceEntityId', entityId, MAX_ID_LENGTH),
      check.required(line, 'relationshipType', relationshipType, MAX_ID_LENGTH),
      check.required(line, 'targetEntityId', superiorId, MAX_ID_LENGTH),
    ].every(Boolean)
    if (!filled) continue
    if (!(RELATIONSHIP_TYPES as readonly string[]).includes(relationshipType)) {
      check.error(
        line,
        `relationshipType ${relationshipType} is not one of: ${RELATIONSHIP_TYPES.join(', ')}`
      )
      continue
    }
    if (entityId === superiorId) {
      check.error(line, `${entityId} cannot be its own superior`)
      continue
    }
    const earlier = placed.get(entityId)
    if (!earlier) placed.set(entityId, { line, entityId, superiorId })
    else if (earlier.superiorId !== superiorId) {
      check.error(
        line,
        `${entityId} is already placed under ${earlier.superiorId} on line ${earlier.line}`
      )
    }
  }
  return check.result([...placed.values()])
}

/** Each row gives an Entity a Capability. Repeating a row is harmless. */
export function validateEntityCapabilityRows(
  rows: CsvRow<typeof ENTITY_CAPABILITIES_CSV>[]
): Validated<Lined<CapabilityLink>> {
  const check = new RowChecker(ENTITY_CAPABILITIES_CSV)
  const links = new Map<string, Lined<CapabilityLink>>()
  for (const { line, values } of rows) {
    const { entityId, capabilityId } = values
    const filled = [
      check.required(line, 'entityId', entityId, MAX_ID_LENGTH),
      check.required(line, 'capabilityId', capabilityId, MAX_ID_LENGTH),
    ].every(Boolean)
    const key = JSON.stringify([entityId, capabilityId])
    if (filled && !links.has(key)) links.set(key, { line, entityId, capabilityId })
  }
  return check.result([...links.values()])
}

/** Collects row errors for one file. */
class RowChecker {
  private readonly errors: ImportError[] = []
  private readonly firstLineOf = new Map<string, number>()

  constructor(private readonly file: CsvFile) {}

  /** Returns whether the value passed. */
  required(line: number, column: string, value: string, maxLength: number): boolean {
    const problem = !value
      ? `${column} is empty`
      : value.length > maxLength
        ? `${column} is longer than ${maxLength} characters`
        : null
    if (problem) this.error(line, problem)
    return !problem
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

  error(line: number, message: string): void {
    this.errors.push({ file: this.file.fileName, line, message })
  }
}
