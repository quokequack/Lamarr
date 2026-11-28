import { readFile } from 'node:fs/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Pool } from 'pg'
import { createHash, randomUUID } from 'node:crypto'
import { reserveGeneration, completeGeneration } from '../../server/generationRepository'
import type { StoredGeneration } from '../../server/generationRepository'

const connectionString = process.env.TEST_DATABASE_URL
if (!connectionString)
  throw new Error('Defina TEST_DATABASE_URL para um banco PostgreSQL de teste dedicado.')
const database = new Pool({
  connectionString,
  max: 12,
  connectionTimeoutMillis: 5000,
  query_timeout: 3000,
})
const identities: string[] = []
function request(identity = randomUUID(), limit = 5) {
  identities.push(identity)
  return { identity, limit, requestId: randomUUID(), fingerprint: 'answers' }
}
beforeAll(async () => {
  const migration = await readFile(
    new URL('../../server/migrations/001_generation.sql', import.meta.url),
    'utf8',
  )
  await database.query(migration)
  // Reapplying the migration must preserve existing data and constraints.
  await database.query(migration)
})
afterAll(async () => {
  for (const identity of identities) {
    const hash = createHash('sha256').update(identity).digest('hex')
    await database.query('DELETE FROM generation_requests WHERE identity_hash = $1', [hash])
    await database.query('DELETE FROM generation_quotas WHERE identity_hash = $1', [hash])
  }
  await database.end()
})
describe('PostgreSQL generation repository', () => {
  it('admits only five of twelve concurrent visitor attempts', async () => {
    const input = request()
    const results = await Promise.all(
      Array.from({ length: 12 }, () =>
        reserveGeneration(database, { ...input, requestId: randomUUID() }),
      ),
    )
    expect(results.filter((result) => result.status === 201)).toHaveLength(5)
    expect(results.filter((result) => result.status === 429)).toHaveLength(7)
    const versions = results
      .flatMap((result) => (result.status === 201 ? [result.version] : []))
      .sort()
    expect(versions).toEqual([1, 2, 3, 4, 5])
  })
  it('admits a concurrent duplicate only once and replays its completed JSON result', async () => {
    const input = request()
    const admissions = await Promise.all(
      Array.from({ length: 8 }, () => reserveGeneration(database, input)),
    )
    expect(admissions.filter((result) => result.status === 201)).toHaveLength(1)
    expect(admissions.filter((result) => result.status === 409)).toHaveLength(7)
    const accepted = admissions.find((result) => result.status === 201)!
    if (accepted.status !== 201) throw new Error('Expected reservation')
    const result = {
      trail: { id: randomUUID() },
      metrics: { provider: 'server', inputTokens: 10 },
    } as StoredGeneration
    await completeGeneration(database, accepted.reservation, result)
    expect(await reserveGeneration(database, input)).toEqual({ status: 200, result })
    expect(await reserveGeneration(database, { ...input, fingerprint: 'changed' })).toEqual({
      status: 409,
    })
    const next = await reserveGeneration(database, { ...input, requestId: randomUUID() })
    expect(next).toMatchObject({ status: 201, version: 2 })
  })
  it('gives separate identities their own quota and permits twenty authenticated attempts', async () => {
    const input = request(undefined, 20)
    for (let index = 0; index < 20; index++)
      expect(
        await reserveGeneration(database, { ...input, requestId: randomUUID() }),
      ).toMatchObject({ status: 201 })
    expect(await reserveGeneration(database, { ...input, requestId: randomUUID() })).toEqual({
      status: 429,
    })
    expect(await reserveGeneration(database, request())).toMatchObject({ status: 201, version: 1 })
  })
  it('rolls back failed reservations without consuming quota or poisoning the pool', async () => {
    const input = request()
    await expect(
      reserveGeneration(database, { ...input, requestId: 'invalid-uuid' }),
    ).rejects.toThrow()
    expect(await reserveGeneration(database, input)).toMatchObject({ status: 201, version: 1 })
  })
})

describe('bounded reservations and global quotas', () => {
  it('fails promptly on a held quota lock and releases the connection for retry', async () => {
    const input = request()
    const accepted = await reserveGeneration(database, input)
    if (accepted.status !== 201) throw new Error('Expected reservation')
    const blocker = await database.connect()
    try {
      await blocker.query('BEGIN')
      await blocker.query(
        'SELECT attempts FROM generation_quotas WHERE identity_hash = $1 AND usage_day = $2 FOR UPDATE',
        [accepted.reservation.identityHash, accepted.reservation.day],
      )
      await expect(
        reserveGeneration(database, { ...input, requestId: randomUUID() }),
      ).rejects.toMatchObject({ code: '55P03' })
    } finally {
      await blocker.query('ROLLBACK')
      blocker.release()
    }
    expect(await reserveGeneration(database, { ...input, requestId: randomUUID() })).toMatchObject({
      status: 201,
      version: 2,
    })
  })

  it('enforces a shared global cap across concurrent identities', async () => {
    const globalQuotaKey = randomUUID()
    identities.push(`system:global:${globalQuotaKey}`)
    const attempts = Array.from({ length: 10 }, () => ({
      ...request(),
      globalLimit: 3,
      globalQuotaKey,
    }))
    const results = await Promise.all(attempts.map((input) => reserveGeneration(database, input)))
    expect(results.filter((result) => result.status === 201)).toHaveLength(3)
    expect(results.filter((result) => result.status === 429)).toHaveLength(7)
  })

  it('does not consume global quota for rejected requests, duplicate requests or saved replays', async () => {
    const globalQuotaKey = randomUUID()
    identities.push(`system:global:${globalQuotaKey}`)
    const input = { ...request(undefined, 1), globalLimit: 2, globalQuotaKey }
    const first = await reserveGeneration(database, input)
    if (first.status !== 201) throw new Error('Expected reservation')
    expect(await reserveGeneration(database, input)).toEqual({ status: 409 })
    expect(await reserveGeneration(database, { ...input, requestId: randomUUID() })).toEqual({
      status: 429,
    })
    const result = {
      trail: { id: randomUUID() },
      metrics: { provider: 'server', inputTokens: 1 },
    } as StoredGeneration
    await completeGeneration(database, first.reservation, result)
    expect(await reserveGeneration(database, input)).toEqual({ status: 200, result })
    expect(
      await reserveGeneration(database, { ...request(), globalLimit: 2, globalQuotaKey }),
    ).toMatchObject({ status: 201 })
    expect(
      await reserveGeneration(database, { ...request(), globalLimit: 2, globalQuotaKey }),
    ).toEqual({ status: 429 })
  })
})
