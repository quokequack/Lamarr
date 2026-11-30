import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import type {
  LearningTrail,
  TrailGenerationInput,
  TrailGenerationMetrics,
} from '../src/domain/learning.js'

function deriveKey(
  password: string,
  salt: Buffer,
  length: number,
  options: { N: number; r: number; p: number } = { N: 16384, r: 8, p: 1 },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, length, options, (error, derived) => {
      if (error) reject(error)
      else resolve(derived as Buffer)
    })
  })
}
const sessionLifetimeDays = 30
const resetLifetimeMinutes = 30

export interface AuthUser {
  id: string
  email: string
}

export interface SavedTrail {
  id: string
  trail: LearningTrail
  createdAt: string
  updatedAt: string
}

export interface TrailPage {
  trails: SavedTrail[]
  page: number
  pageSize: number
  total: number
  pageCount: number
}

export interface TrailSaveInput {
  trail: LearningTrail
  sourceQuestionnaire?: TrailGenerationInput
  generationMetrics?: TrailGenerationMetrics
}

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

function createToken(): string {
  return randomBytes(32).toString('base64url')
}

function passwordRecord(salt: Buffer, hash: Buffer): string {
  return `scrypt$16384$8$1$${salt.toString('base64url')}$${hash.toString('base64url')}`
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const hash = await deriveKey(password, salt, 64)
  return passwordRecord(salt, hash)
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [, n, r, p, saltValue, hashValue] = stored.split('$')
  if (!n || !r || !p || !saltValue || !hashValue) return false
  try {
    const expected = Buffer.from(hashValue, 'base64url')
    const actual = await deriveKey(password, Buffer.from(saltValue, 'base64url'), expected.length, {
      N: Number(n),
      r: Number(r),
      p: Number(p),
    })
    return actual.length === expected.length && timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}

async function createSession(client: Pool | PoolClient, userId: string): Promise<string> {
  const token = createToken()
  await client.query(
    `INSERT INTO auth_sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + interval '${sessionLifetimeDays} days')`,
    [digest(token), userId],
  )
  return token
}

export async function registerUser(
  database: Pool,
  input: { email: string; password: string; trail?: TrailSaveInput },
): Promise<{ user: AuthUser; sessionToken: string; savedTrail?: SavedTrail }> {
  const client = await database.connect()
  try {
    await client.query('BEGIN')
    const user = { id: randomUUID(), email: normalizeEmail(input.email) }
    const passwordHash = await hashPassword(input.password)
    await client.query(`INSERT INTO app_users (id, email, password_hash) VALUES ($1, $2, $3)`, [
      user.id,
      user.email,
      passwordHash,
    ])
    const sessionToken = await createSession(client, user.id)
    const savedTrail = input.trail ? await saveTrail(client, user.id, input.trail) : undefined
    await client.query('COMMIT')
    return { user, sessionToken, savedTrail }
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
}

export async function authenticateUser(
  database: Pool,
  email: string,
  password: string,
): Promise<{ user: AuthUser; sessionToken: string } | null> {
  const result = await database.query<{ id: string; email: string; password_hash: string }>(
    'SELECT id, email, password_hash FROM app_users WHERE lower(email) = lower($1)',
    [normalizeEmail(email)],
  )
  const record = result.rows[0]
  if (!record || !(await verifyPassword(password, record.password_hash))) return null
  const sessionToken = await createSession(database, record.id)
  return { user: { id: record.id, email: record.email }, sessionToken }
}

export async function findUserBySession(
  database: Pool,
  sessionToken: string | undefined,
): Promise<AuthUser | null> {
  if (!sessionToken) return null
  const result = await database.query<AuthUser>(
    `SELECT u.id, u.email FROM auth_sessions s
     JOIN app_users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [digest(sessionToken)],
  )
  return result.rows[0] ?? null
}

export async function deleteSession(
  database: Pool,
  sessionToken: string | undefined,
): Promise<void> {
  if (!sessionToken) return
  await database.query('DELETE FROM auth_sessions WHERE token_hash = $1', [digest(sessionToken)])
}

async function saveTrail(
  database: Pool | PoolClient,
  ownerId: string,
  input: TrailSaveInput,
): Promise<SavedTrail> {
  const result = await database.query<{
    id: string
    trail: LearningTrail
    created_at: Date
    updated_at: Date
  }>(
    `INSERT INTO saved_trails
       (id, owner_id, source_trail_id, trail, source_questionnaire, generation_metrics)
     VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb)
     ON CONFLICT (owner_id, source_trail_id) DO UPDATE SET updated_at = saved_trails.updated_at
     RETURNING id, trail, created_at, updated_at`,
    [
      randomUUID(),
      ownerId,
      input.trail.id,
      JSON.stringify(input.trail),
      input.sourceQuestionnaire ? JSON.stringify(input.sourceQuestionnaire) : null,
      input.generationMetrics ? JSON.stringify(input.generationMetrics) : null,
    ],
  )
  return mapSavedTrail(result.rows[0])
}

function mapSavedTrail(row: {
  id: string
  trail: LearningTrail
  created_at: Date
  updated_at: Date
}): SavedTrail {
  return {
    id: row.id,
    trail: row.trail,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  }
}

export async function saveUserTrail(
  database: Pool,
  ownerId: string,
  input: TrailSaveInput,
): Promise<SavedTrail> {
  return saveTrail(database, ownerId, input)
}

export async function listUserTrails(
  database: Pool,
  ownerId: string,
  page: number,
  pageSize: number,
): Promise<TrailPage> {
  const offset = (page - 1) * pageSize
  const [rows, count] = await Promise.all([
    database.query<{ id: string; trail: LearningTrail; created_at: Date; updated_at: Date }>(
      `SELECT id, trail, created_at, updated_at FROM saved_trails
       WHERE owner_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
      [ownerId, pageSize, offset],
    ),
    database.query<{ total: string }>(
      'SELECT count(*)::text AS total FROM saved_trails WHERE owner_id = $1',
      [ownerId],
    ),
  ])
  const total = Number(count.rows[0]?.total ?? 0)
  return {
    trails: rows.rows.map(mapSavedTrail),
    page,
    pageSize,
    total,
    pageCount: Math.ceil(total / pageSize),
  }
}

export async function findUserTrail(
  database: Pool,
  ownerId: string,
  trailId: string,
): Promise<SavedTrail | null> {
  const result = await database.query<{
    id: string
    trail: LearningTrail
    created_at: Date
    updated_at: Date
  }>(`SELECT id, trail, created_at, updated_at FROM saved_trails WHERE owner_id = $1 AND id = $2`, [
    ownerId,
    trailId,
  ])
  return result.rows[0] ? mapSavedTrail(result.rows[0]) : null
}

export async function deleteUserTrail(
  database: Pool,
  ownerId: string,
  trailId: string,
): Promise<boolean> {
  const result = await database.query('DELETE FROM saved_trails WHERE owner_id = $1 AND id = $2', [
    ownerId,
    trailId,
  ])
  return result.rowCount === 1
}

export async function requestPasswordReset(database: Pool, email: string): Promise<string | null> {
  const result = await database.query<{ id: string }>(
    'SELECT id FROM app_users WHERE lower(email) = lower($1)',
    [normalizeEmail(email)],
  )
  const userId = result.rows[0]?.id
  if (!userId) return null
  const token = createToken()
  await database.query(
    `INSERT INTO password_reset_tokens (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + interval '${resetLifetimeMinutes} minutes')`,
    [digest(token), userId],
  )
  return token
}

export async function resetPassword(
  database: Pool,
  token: string,
  password: string,
): Promise<boolean> {
  const client = await database.connect()
  try {
    await client.query('BEGIN')
    const tokenResult = await client.query<{ user_id: string }>(
      `SELECT user_id FROM password_reset_tokens
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() FOR UPDATE`,
      [digest(token)],
    )
    const userId = tokenResult.rows[0]?.user_id
    if (!userId) {
      await client.query('ROLLBACK')
      return false
    }
    await client.query('UPDATE app_users SET password_hash = $1 WHERE id = $2', [
      await hashPassword(password),
      userId,
    ])
    await client.query('UPDATE password_reset_tokens SET used_at = now() WHERE token_hash = $1', [
      digest(token),
    ])
    await client.query('DELETE FROM auth_sessions WHERE user_id = $1', [userId])
    await client.query('COMMIT')
    return true
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
}
