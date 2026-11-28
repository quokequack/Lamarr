import { readFile } from 'node:fs/promises'
import { Pool } from 'pg'

const connectionString = process.env.DATABASE_URL
if (!connectionString)
  throw new Error('Defina DATABASE_URL no ambiente do servidor antes de migrar.')
const database = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 5000 })
try {
  const migration = await readFile(
    new URL('../../server/migrations/001_generation.sql', import.meta.url),
    'utf8',
  )
  const client = await database.connect()
  try {
    await client.query('BEGIN')
    await client.query(migration)
    await client.query('COMMIT')
    console.info('PostgreSQL: migração 001_generation aplicada.')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
} finally {
  await database.end()
}
