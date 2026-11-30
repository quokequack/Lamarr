import { readdir, readFile } from 'node:fs/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Pool } from 'pg'
import { randomUUID } from 'node:crypto'
import {
  deleteUserTrail,
  findUserTrail,
  listUserTrails,
  registerUser,
  saveUserTrail,
} from '../../server/authRepository'
import type { LearningTrail } from '../../src/domain/learning'

const connectionString = process.env.TEST_DATABASE_URL
if (!connectionString)
  throw new Error('Defina TEST_DATABASE_URL para um banco PostgreSQL de teste dedicado.')
const database = new Pool({ connectionString, max: 6, connectionTimeoutMillis: 5000 })
const emails = [`first-${randomUUID()}@example.com`, `second-${randomUUID()}@example.com`]

const trail: LearningTrail = {
  id: `generated-${randomUUID()}`,
  title: 'Trilha de TypeScript',
  summary: 'Aprenda TypeScript com prática.',
  objective: { topic: 'TypeScript', outcome: 'deepen', targetLevel: 'beginner' },
  preferences: {
    dailyStudyHours: 1,
    format: 'balanced',
    methods: ['practice'],
    preferredPeriod: 'evening',
    availableResources: ['computer'],
    budget: 'free',
  },
  duration: { amount: 1, unit: 'weeks' },
  schedule: {
    startDate: '2099-01-01',
    endDate: '2099-01-08',
    studyDaysPerWeek: 2,
    dailyStudyHours: 1,
    totalStudyHours: 2,
  },
  modules: [
    {
      id: 'module-1',
      title: 'Fundamentos',
      description: 'Pratique os tipos básicos.',
      level: 'beginner',
      activities: [
        {
          id: 'activity-1',
          title: 'Praticar tipos',
          description: 'Declare variáveis tipadas.',
          duration: { amount: 30, unit: 'minutes' },
          materials: [
            {
              id: 'material-1',
              title: 'Handbook',
              type: 'article',
              url: 'https://www.typescriptlang.org/docs/',
              author: 'TypeScript',
              isFree: true,
            },
          ],
          scheduledDate: '2099-01-01',
          completed: false,
        },
      ],
    },
  ],
  status: 'ready',
  generationVersion: 1,
  promptVersion: 'trail-v1.1.0',
  createdAt: '2099-01-01T00:00:00.000Z',
  updatedAt: '2099-01-01T00:00:00.000Z',
}

beforeAll(async () => {
  const migrationDirectory = new URL('../../server/migrations/', import.meta.url)
  const files = (await readdir(migrationDirectory)).filter((file) => file.endsWith('.sql')).sort()
  for (const file of files)
    await database.query(await readFile(new URL(file, migrationDirectory), 'utf8'))
})

afterAll(async () => {
  await database.query('DELETE FROM app_users WHERE email = ANY($1)', [emails])
  await database.end()
})

describe('PostgreSQL account and trail repository', () => {
  it('keeps saved trails isolated and idempotent between owners', async () => {
    const first = await registerUser(database, { email: emails[0], password: 'first-password-123' })
    const second = await registerUser(database, {
      email: emails[1],
      password: 'second-password-123',
    })
    const firstSaved = await saveUserTrail(database, first.user.id, { trail })
    const replay = await saveUserTrail(database, first.user.id, { trail })
    await saveUserTrail(database, second.user.id, { trail })

    expect(replay.id).toBe(firstSaved.id)
    expect((await listUserTrails(database, first.user.id, 1, 10)).total).toBe(1)
    expect((await listUserTrails(database, second.user.id, 1, 10)).total).toBe(1)
    expect(await findUserTrail(database, second.user.id, firstSaved.id)).toBeNull()
    expect(await deleteUserTrail(database, second.user.id, firstSaved.id)).toBe(false)
    expect(await deleteUserTrail(database, first.user.id, firstSaved.id)).toBe(true)
    expect((await listUserTrails(database, first.user.id, 1, 10)).total).toBe(0)
  })
})
