import type { Pool } from 'pg'

export async function removeExpiredGenerations(database: Pool): Promise<number> {
  const result = await database.query('DELETE FROM generation_quotas WHERE expires_at < now()')
  return result.rowCount ?? 0
}
