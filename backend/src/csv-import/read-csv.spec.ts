import { ENTITIES_CSV } from './csv-files'
import { readCsv } from './read-csv'

const csv = (text: string) => Buffer.from(text)

describe('readCsv', () => {
  it('reads rows, trimming values and skipping blank lines', () => {
    const { rows, errors } = readCsv(
      ENTITIES_CSV,
      csv('entityId,name\n ENT-001 , Army HQ \n\nENT-002,"1st, Division"\n')
    )
    expect(errors).toEqual([])
    expect(rows).toEqual([
      { line: 2, values: { entityId: 'ENT-001', name: 'Army HQ' } },
      { line: 4, values: { entityId: 'ENT-002', name: '1st, Division' } },
    ])
  })

  it('accepts columns in any order, Windows line endings and a byte-order mark', () => {
    const { rows, errors } = readCsv(ENTITIES_CSV, csv('﻿name,entityId\r\nArmy HQ,ENT-001\r\n'))
    expect(errors).toEqual([])
    expect(rows[0].values).toEqual({ entityId: 'ENT-001', name: 'Army HQ' })
  })

  it('rejects a wrong header on line 1', () => {
    const { errors } = readCsv(ENTITIES_CSV, csv('id,name\nENT-001,Army HQ\n'))
    expect(errors).toEqual([
      { file: 'entities.csv', line: 1, message: 'The header must be entityId,name, got id,name' },
    ])
  })

  it('rejects an empty file', () => {
    expect(readCsv(ENTITIES_CSV, csv('')).errors[0].message).toMatch(/empty/)
  })

  it('reports rows with the wrong number of values by line', () => {
    const { errors } = readCsv(ENTITIES_CSV, csv('entityId,name\nENT-001,Army HQ\nENT-002\n'))
    expect(errors).toEqual([{ file: 'entities.csv', line: 3, message: 'Expected 2 values, got 1' }])
  })

  it('gives the line a row starts on when a quoted value spans lines', () => {
    const { rows } = readCsv(
      ENTITIES_CSV,
      csv('entityId,name\nENT-001,"Army\r\nHQ"\nENT-002,1st Division\n')
    )
    expect(rows.map((row) => row.line)).toEqual([2, 4])
  })

  it('reads a file with only a header as no rows', () => {
    expect(readCsv(ENTITIES_CSV, csv('entityId,name\n'))).toEqual({ rows: [], errors: [] })
  })

  it('reports broken quoting instead of throwing', () => {
    const { errors } = readCsv(ENTITIES_CSV, csv('entityId,name\nENT-001,"Army HQ\n'))
    expect(errors).toHaveLength(1)
    expect(errors[0].file).toBe('entities.csv')
  })
})
