import { createHash } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import type { LearningTrail, TrailGenerationMetrics } from '../src/domain/learning.js'

export interface StoredGeneration {
  trail: LearningTrail
  metrics: TrailGenerationMetrics
}

interface GenerationReservation {
  identityHash: string
  day: string
  requestId: string
}

export type GenerationAdmission =
  | { status: 201; version: number; reservation: GenerationReservation }
  | { status: 200; result: StoredGeneration }
  | { status: 409 | 429 }

interface ReserveGenerationInput {
  identity: string
  limit: number
  requestId: string
  fingerprint: string
  globalLimit?: number
  globalQuotaKey?: string
}

function createReservation(input: ReserveGenerationInput): GenerationReservation {
  return {
    identityHash: createHash('sha256').update(input.identity).digest('hex'),
    day: new Date().toISOString().slice(0, 10),
    requestId: input.requestId,
  }
}

async function lockQuota(client: PoolClient, identityHash: string, day: string): Promise<number> {
  await client.query(
    `INSERT INTO generation_quotas (identity_hash, usage_day, expires_at)
    VALUES ($1, $2, $2::date + interval '2 days') ON CONFLICT DO NOTHING`,
    [identityHash, day],
  )
  const quota = await client.query<{ attempts: number }>(
    `SELECT attempts FROM generation_quotas
    WHERE identity_hash = $1 AND usage_day = $2 FOR UPDATE`,
    [identityHash, day],
  )
  return quota.rows[0].attempts
}

async function incrementQuota(
  client: PoolClient,
  identityHash: string,
  day: string,
): Promise<void> {
  await client.query(
    `UPDATE generation_quotas SET attempts = attempts + 1
    WHERE identity_hash = $1 AND usage_day = $2`,
    [identityHash, day],
  )
}

async function admitGeneration(
  client: PoolClient,
  input: ReserveGenerationInput,
  reservation: GenerationReservation,
): Promise<GenerationAdmission> {
  const { identityHash, day, requestId } = reservation
  let globalIdentityHash: string | undefined
  let globalCount = 0
  if (input.globalLimit !== undefined) {
    const hasInvalidLimit = !Number.isInteger(input.globalLimit) || input.globalLimit < 1
    if (hasInvalidLimit)
      throw new Error('O limite global de geração precisa ser um inteiro positivo.')
    globalIdentityHash = createHash('sha256')
      .update(`system:global:${input.globalQuotaKey ?? 'daily-generations'}`)
      .digest('hex')
    // Acquire the global lock before the identity lock, in the same order for all callers.
    globalCount = await lockQuota(client, globalIdentityHash, day)
  }
  const count = await lockQuota(client, identityHash, day)
  const existing = await client.query<{ fingerprint: string; result: StoredGeneration | null }>(
    `SELECT fingerprint, result FROM generation_requests
    WHERE identity_hash = $1 AND usage_day = $2 AND request_id = $3`,
    [identityHash, day, requestId],
  )
  const previous = existing.rows[0]
  if (previous) {
    if (previous.fingerprint !== input.fingerprint) return { status: 409 }
    if (previous.result) return { status: 200, result: previous.result }
    return { status: 409 }
  }
  if (count >= input.limit) return { status: 429 }
  const hasReachedGlobalLimit = input.globalLimit !== undefined && globalCount >= input.globalLimit
  if (hasReachedGlobalLimit) return { status: 429 }
  if (globalIdentityHash) await incrementQuota(client, globalIdentityHash, day)
  await incrementQuota(client, identityHash, day)
  await client.query(
    `INSERT INTO generation_requests (identity_hash, usage_day, request_id, fingerprint, state, expires_at)
    VALUES ($1, $2, $3, $4, 'generating', $2::date + interval '2 days')`,
    [identityHash, day, requestId, input.fingerprint],
  )
  return { status: 201, version: count + 1, reservation }
}

export class GenerationReservationTimeoutError extends Error {
  readonly code = 'GENERATION_RESERVATION_TIMEOUT'
  constructor() {
    super('A reserva de geração excedeu o prazo de três segundos.')
    this.name = 'GenerationReservationTimeoutError'
  }
}

async function runReservation(
  client: PoolClient,
  input: ReserveGenerationInput,
): Promise<GenerationAdmission> {
  await client.query('BEGIN')
  await client.query(
    `SELECT set_config('lock_timeout', '1000ms', true), set_config('statement_timeout', '2500ms', true)`,
  )
  const admission = await admitGeneration(client, input, createReservation(input))
  await client.query('COMMIT')
  return admission
}

export async function reserveGeneration(
  database: Pool,
  input: ReserveGenerationInput,
): Promise<GenerationAdmission> {
  const client = await database.connect()
  let shouldDestroyConnection = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new GenerationReservationTimeoutError()), 3000)
  })
  try {
    return await Promise.race([runReservation(client, input), deadline])
  } catch (error) {
    shouldDestroyConnection = error instanceof GenerationReservationTimeoutError
    if (shouldDestroyConnection) throw error
    try {
      await client.query('ROLLBACK')
    } catch {
      shouldDestroyConnection = true
    }
    throw error
  } finally {
    clearTimeout(timer)
    client.release(shouldDestroyConnection)
  }
}

export async function completeGeneration(
  database: Pool,
  reservation: GenerationReservation,
  result: StoredGeneration,
): Promise<void> {
  const updated = await database.query(
    `UPDATE generation_requests SET state = 'ready', result = $4::jsonb
    WHERE identity_hash = $1 AND usage_day = $2 AND request_id = $3 AND state = 'generating'`,
    [reservation.identityHash, reservation.day, reservation.requestId, JSON.stringify(result)],
  )
  if (updated.rowCount !== 1)
    throw new Error('A reserva de geração não foi encontrada no PostgreSQL.')
}
