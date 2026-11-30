import { readdir, readFile } from 'node:fs/promises'
import { Pool } from 'pg'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const connectionString = process.env.DATABASE_URL
if (!connectionString)
  throw new Error('Defina DATABASE_URL no ambiente do servidor antes de migrar.')
const database = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 5000 })
try {
  const client = await database.connect()
  try {
    await client.query('BEGIN')
    const directory = new URL('../../server/migrations/', import.meta.url)
    const files = (await readdir(directory)).filter((file) => file.endsWith('.sql')).sort()
    for (const file of files) {
      await client.query(await readFile(join(fileURLToPath(directory), file), 'utf8'))
    }
    await client.query('COMMIT')
    console.info(`PostgreSQL: ${files.length} migrações aplicadas.`)
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
} finally {
  await database.end()
}
