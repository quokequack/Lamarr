import { Pool } from 'pg'

let pool: Pool | undefined

export function getPostgresDatabase(connectionString = process.env.DATABASE_URL ?? ''): Pool {
  if (!connectionString) throw new Error('DATABASE_URL não configurada no servidor.')
  if (pool) return pool
  pool = new Pool({
    connectionString,
    max: 5,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    query_timeout: 3000,
    statement_timeout: 2500,
    lock_timeout: 1000,
    idle_in_transaction_session_timeout: 5000,
    application_name: 'lamarr-api',
  })
  pool.on('error', () => console.error(JSON.stringify({ event: 'database.idle-error' })))
  return pool
}

export async function closePostgresDatabase(): Promise<void> {
  const current = pool
  pool = undefined
  await current?.end()
}
