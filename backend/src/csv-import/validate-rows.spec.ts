import { CAPABILITIES_CSV, ENTITIES_CSV } from './csv-files'
import { readCsv } from './read-csv'
import { validateCapabilityRows, validateEntityRows } from './validate-rows'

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
