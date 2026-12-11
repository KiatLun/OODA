import { ConcurrentChangeError, isWriteConflict } from './next-id'
import { runUpsertBatches, UPSERT_BATCH_SIZE } from './upsert-batches'

const int = (n: number) => ({ toNumber: () => n })
const result = (values: Record<string, number>) => ({
  records: [
    {
      has: (key: string) => key in values,
      get: (key: string) => int(values[key]),
    },
  ],
})

describe('runUpsertBatches', () => {
  it('sums counts over batches', async () => {
    const rows = Array.from({ length: UPSERT_BATCH_SIZE + 1 }, (_, i) => ({ i }))
    const run = jest
      .fn()
      .mockResolvedValueOnce(result({ created: 600, updated: 100 }))
      .mockResolvedValueOnce(result({ created: 1, updated: 0 }))
    const counts = await runUpsertBatches(run, 'CYPHER', rows, {} as never)
    expect(run).toHaveBeenCalledTimes(2)
    expect(counts).toEqual({ created: 601, updated: 100, unchanged: 300 })
  })

  it('fails as a retryable conflict when a row no longer matched', async () => {
    const run = jest.fn().mockResolvedValue(result({ matched: 1, created: 1, updated: 0 }))
    const error = await runUpsertBatches(run, 'CYPHER', [{}, {}], {} as never).catch((e) => e)
    expect(error).toBeInstanceOf(ConcurrentChangeError)
    expect(isWriteConflict(error)).toBe(true)
  })
})
