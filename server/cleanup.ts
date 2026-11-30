import { randomUUID } from 'node:crypto'
import { getPostgresDatabase, closePostgresDatabase } from './database.js'
import { removeExpiredGenerations } from './retention.js'
import { recordOperation } from './telemetry.js'

try {
  const count = await removeExpiredGenerations(getPostgresDatabase())
  recordOperation('retention.completed', { requestId: randomUUID(), removedQuotas: count })
} finally {
  await closePostgresDatabase()
}
