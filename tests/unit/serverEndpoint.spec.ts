import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { input } from '../fixtures/generation'
import { TRAIL_PROMPT_VERSION, TRAIL_SCHEMA_VERSION } from '../../src/domain/trailSchema'

const state = vi.hoisted(() => ({ provider: vi.fn(), reserve: vi.fn(), complete: vi.fn() }))
vi.mock('../../server/generation', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  generateWithAI: state.provider,
}))
vi.mock('../../server/database', () => ({ getPostgresDatabase: () => ({}) }))
vi.mock('../../server/generationRepository', () => ({
  reserveGeneration: state.reserve,
  completeGeneration: state.complete,
}))
import { generateTrail } from '../../server/index'

async function post(body: unknown = input, authorization?: string) {
  const response = {
    code: 200,
    body: undefined as unknown,
    status(code: number) {
      this.code = code
      return this
    },
    json(value: unknown) {
      this.body = value
    },
  }
  await generateTrail(
    {
      method: 'POST',
      ip: '127.0.0.1',
      headers: {},
      get: () => authorization,
      body: {
        requestId: crypto.randomUUID(),
        input: body,
        promptVersion: TRAIL_PROMPT_VERSION,
        schemaVersion: TRAIL_SCHEMA_VERSION,
      },
    },
    response,
  )
  return response
}
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('OPENAI_API_KEY', 'test-provider-secret')
  vi.spyOn(console, 'info').mockImplementation(() => {})
  state.reserve.mockResolvedValue({
    status: 201,
    version: 1,
    reservation: { identityHash: 'identity', day: '2099-01-01', requestId: 'request' },
  })
  state.complete.mockResolvedValue(undefined)
  state.provider.mockResolvedValue({
    trail: { id: 'trail' },
    usage: { inputTokens: 10, outputTokens: 20 },
  })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})
describe('HTTP generation boundary', () => {
  it('does not grant authenticated quotas from arbitrary headers', async () => {
    expect((await post(input, 'Bearer unverified')).code).toBe(401)
    expect(state.reserve).not.toHaveBeenCalled()
    expect(state.provider).not.toHaveBeenCalled()
  })
  it('returns a saved result without billing the provider again', async () => {
    state.reserve.mockResolvedValueOnce({ status: 200, result: { trail: { id: 'saved' } } })
    expect((await post()).body).toEqual({ trail: { id: 'saved' } })
    expect(state.provider).not.toHaveBeenCalled()
  })
  it.each([409, 429])('respects database admission HTTP %s', async (status) => {
    state.reserve.mockResolvedValueOnce({ status })
    expect((await post()).code).toBe(status)
    expect(state.provider).not.toHaveBeenCalled()
  })
  it('reserves visitor quota by connection IP and persists the result', async () => {
    expect((await post()).code).toBe(200)
    expect(state.reserve.mock.calls[0][1]).toMatchObject({ identity: 'ip:127.0.0.1', limit: 5 })
    expect(state.complete).toHaveBeenCalledTimes(1)
  })
  it('fails safely when PostgreSQL is unavailable without calling the provider', async () => {
    state.reserve.mockRejectedValueOnce(new Error('database connection contains secret'))
    expect((await post()).code).toBe(503)
    expect(state.provider).not.toHaveBeenCalled()
    const logs = JSON.stringify(vi.mocked(console.info).mock.calls)
    expect(logs).toContain('database-admission')
    expect(logs).not.toContain('contains secret')
    expect(logs).not.toContain(input.learner.email)
  })
  it('preserves provider failure as recoverable HTTP error', async () => {
    state.provider.mockRejectedValueOnce(new Error('timeout'))
    expect((await post()).code).toBe(503)
    expect(state.complete).not.toHaveBeenCalled()
  })
  it('rejects invalid input and recomputes client-provided availability', async () => {
    expect((await post({ ...input, currentLevel: 'invalid' })).code).toBe(400)
    await post({ ...input, availability: { ...input.availability, totalStudyHours: 999 } })
    expect(state.provider.mock.calls[0][0].availability.totalStudyHours).toBe(24)
  })
})
