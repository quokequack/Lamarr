import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { removeExpiredGenerations } from '../../server/retention'

const connectionString = process.env.TEST_DATABASE_URL
if (!connectionString) throw new Error('Defina TEST_DATABASE_URL para banco dedicado de testes.')
const database = new Pool({ connectionString })
const expiredIdentity = randomUUID()
const currentIdentity = randomUUID()
beforeAll(async () => {
  await database.query(
    await readFile(new URL('../../server/migrations/001_generation.sql', import.meta.url), 'utf8'),
  )
})
afterAll(async () => {
  await database.query('DELETE FROM generation_quotas WHERE identity_hash = ANY($1::text[])', [
    [expiredIdentity, currentIdentity],
  ])
  await database.end()
})
it('removes expired quota and its requests, retaining current results', async () => {
  for (const [identity, expiresAt] of [
    [expiredIdentity, '2000-01-01'],
    [currentIdentity, '2099-01-01'],
  ]) {
    await database.query(
      'INSERT INTO generation_quotas (identity_hash, usage_day, expires_at) VALUES ($1, current_date, $2)',
      [identity, expiresAt],
    )
    await database.query(
      "INSERT INTO generation_requests (identity_hash, usage_day, request_id, fingerprint, state, expires_at) VALUES ($1, current_date, $2, 'test', 'generating', $3)",
      [identity, randomUUID(), expiresAt],
    )
  }
  expect(await removeExpiredGenerations(database)).toBeGreaterThanOrEqual(1)
  const remaining = await database.query(
    'SELECT identity_hash FROM generation_requests WHERE identity_hash = ANY($1::text[])',
    [[expiredIdentity, currentIdentity]],
  )
  expect(remaining.rows).toEqual([{ identity_hash: currentIdentity }])
})
