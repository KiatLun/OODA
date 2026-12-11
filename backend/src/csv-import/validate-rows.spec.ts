import {
  CAPABILITIES_CSV,
  ENTITIES_CSV,
  ENTITY_CAPABILITIES_CSV,
  RELATIONSHIPS_CSV,
} from './csv-files'
import { readCsv } from './read-csv'
import {
  validateCapabilityRows,
  validateEntityCapabilityRows,
  validateEntityRows,
  validateRelationshipRows,
} from './validate-rows'

const csv = (text: string) => Buffer.from(text)

describe('row validation', () => {
  it('reports empty values and repeated IDs with line numbers', () => {
    const read = readCsv(
      ENTITIES_CSV,
      csv('entityId,name\nENT-001,Army HQ\n,No ID\nENT-001,Again\nENT-003,\n')
    )
    expect(validateEntityRows(read.rows).errors).toEqual([
      { file: 'entities.csv', line: 3, message: 'entityId is empty' },
      { file: 'entities.csv', line: 4, message: 'entityId ENT-001 is already on line 2' },
      { file: 'entities.csv', line: 5, message: 'name is empty' },
    ])
  })

  it('collapses repeated spaces in category names', () => {
    const read = readCsv(
      CAPABILITIES_CSV,
      csv('capabilityId,name,category\nCAP-001,Radio,Long   Range Comms\n')
    )
    expect(validateCapabilityRows(read.rows).rows).toEqual([
      { capabilityId: 'CAP-001', name: 'Radio', category: 'Long Range Comms' },
    ])
  })

  it('rejects names longer than the API allows', () => {
    const read = readCsv(ENTITIES_CSV, csv(`entityId,name\nENT-001,${'x'.repeat(201)}\n`))
    expect(validateEntityRows(read.rows).errors[0].message).toBe(
      'name is longer than 200 characters'
    )
  })
})

describe('relationship rows', () => {
  const validate = (text: string) =>
    validateRelationshipRows(readCsv(RELATIONSHIPS_CSV, csv(text)).rows)
  const header = 'sourceEntityId,relationshipType,targetEntityId\n'

  it('keeps one link per Entity, ignoring repeated rows', () => {
    const { rows, errors } = validate(
      header + 'ENT-002,SUBORDINATE_TO,ENT-001\nENT-002,SUBORDINATE_TO,ENT-001\n'
    )
    expect(errors).toEqual([])
    expect(rows).toEqual([{ line: 2, entityId: 'ENT-002', superiorId: 'ENT-001' }])
  })

  it('rejects unknown types, self-superiors and a second superior', () => {
    const { errors } = validate(
      header +
        'ENT-002,COMMANDS,ENT-001\n' +
        'ENT-003,SUBORDINATE_TO,ENT-003\n' +
        'ENT-004,SUBORDINATE_TO,ENT-002\n' +
        'ENT-004,SUBORDINATE_TO,ENT-003\n' +
        ',SUBORDINATE_TO,ENT-001\n'
    )
    expect(errors).toEqual([
      {
        file: 'relationships.csv',
        line: 2,
        message: 'relationshipType COMMANDS is not one of: SUBORDINATE_TO',
      },
      { file: 'relationships.csv', line: 3, message: 'ENT-003 cannot be its own superior' },
      {
        file: 'relationships.csv',
        line: 5,
        message: 'ENT-004 is already placed under ENT-002 on line 4',
      },
      { file: 'relationships.csv', line: 6, message: 'sourceEntityId is empty' },
    ])
  })
})

describe('Entity capability rows', () => {
  it('ignores repeated pairs and reports empty values', () => {
    const { rows, errors } = validateEntityCapabilityRows(
      readCsv(
        ENTITY_CAPABILITIES_CSV,
        csv('entityId,capabilityId\nENT-001,CAP-001\nENT-001,CAP-001\nENT-002,\n')
      ).rows
    )
    expect(errors).toEqual([
      { file: 'entity_capabilities.csv', line: 4, message: 'capabilityId is empty' },
    ])
    expect(rows).toEqual([])
  })
})
