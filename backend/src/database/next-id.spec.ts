import { Neo4jError } from 'neo4j-driver'
import { compareSequentialIds, createWithNextIdCypher, retryOnWriteConflict } from './next-id'

const constraintError = () =>
  new Neo4jError('already exists', 'Neo.ClientError.Schema.ConstraintValidationFailed', '', '')

describe('retryOnWriteConflict', () => {
  it('retries when another create took the same ID', async () => {
    const create = jest.fn().mockRejectedValueOnce(constraintError()).mockResolvedValue('ok')
    await expect(retryOnWriteConflict(create)).resolves.toBe('ok')
    expect(create).toHaveBeenCalledTimes(2)
  })

  it('retries transient errors such as deadlocks', async () => {
    const deadlock = new Neo4jError(
      'deadlock',
      'Neo.TransientError.Transaction.DeadlockDetected',
      '',
      ''
    )
    const create = jest.fn().mockRejectedValueOnce(deadlock).mockResolvedValue('ok')
    await expect(retryOnWriteConflict(create)).resolves.toBe('ok')
  })

  it('retries when a matched node was deleted by a concurrent write', async () => {
    const gone = new Neo4jError(
      'Unable to load NODE',
      'Neo.ClientError.Statement.EntityNotFound',
      '',
      ''
    )
    const create = jest.fn().mockRejectedValueOnce(gone).mockResolvedValue('ok')
    await expect(retryOnWriteConflict(create)).resolves.toBe('ok')
  })

  it('does not retry other errors', async () => {
    const create = jest.fn().mockRejectedValue(new Error('boom'))
    await expect(retryOnWriteConflict(create)).rejects.toThrow('boom')
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('gives up after the last attempt', async () => {
    const create = jest.fn().mockRejectedValue(constraintError())
    await expect(retryOnWriteConflict(create, 3)).rejects.toBeInstanceOf(Neo4jError)
    expect(create).toHaveBeenCalledTimes(3)
  })
})

describe('compareSequentialIds', () => {
  it('orders by number, not text', () => {
    expect(['ENT-1000', 'ENT-999', 'ENT-010', 'ENT-002'].sort(compareSequentialIds)).toEqual([
      'ENT-002',
      'ENT-010',
      'ENT-999',
      'ENT-1000',
    ])
  })
})

describe('createWithNextIdCypher', () => {
  it('refuses identifiers that could inject Cypher', () => {
    expect(() => createWithNextIdCypher('Entity) DETACH DELETE (x', 'entityId', 'ENT')).toThrow()
    expect(() => createWithNextIdCypher('Entity', 'entityId', "ENT'")).toThrow()
  })
})
