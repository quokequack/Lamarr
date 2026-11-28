import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Pool } from 'pg'
import { reserveGeneration } from '../../server/generationRepository'

const input = {
  identity: 'ip:127.0.0.1',
  limit: 5,
  requestId: '5e278686-bc63-42ef-a07e-134772f75054',
  fingerprint: 'answers',
}
afterEach(() => vi.useRealTimers())

describe('reservation connection recovery', () => {
  it('destroys a stalled connection when the total reservation deadline expires', async () => {
    vi.useFakeTimers()
    const release = vi.fn()
    const query = vi.fn(() => new Promise(() => {}))
    const database = { connect: async () => ({ query, release }) } as unknown as Pool
    const pending = reserveGeneration(database, input)
    const assertion = expect(pending).rejects.toMatchObject({
      code: 'GENERATION_RESERVATION_TIMEOUT',
    })
    await vi.advanceTimersByTimeAsync(3000)
    await assertion
    expect(release).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('preserves the original failure and destroys a connection whose rollback fails', async () => {
    const failure = new Error('database transport failed')
    const release = vi.fn()
    const database = {
      connect: async () => ({ query: vi.fn().mockRejectedValue(failure), release }),
    } as unknown as Pool
    await expect(reserveGeneration(database, input)).rejects.toBe(failure)
    expect(release).toHaveBeenCalledExactlyOnceWith(true)
  })
})
