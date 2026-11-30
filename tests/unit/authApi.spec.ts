// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Pool } from 'pg'
import { createCaptcha } from '../../server/captcha'
import { handleAuthRequest } from '../../server/auth'
import type { AuthResponse } from '../../server/auth'

const state = vi.hoisted(() => ({
  registerUser: vi.fn(),
  authenticateUser: vi.fn(),
  findUserBySession: vi.fn(),
  deleteSession: vi.fn(),
  listUserTrails: vi.fn(),
  findUserTrail: vi.fn(),
  deleteUserTrail: vi.fn(),
  saveUserTrail: vi.fn(),
  requestPasswordReset: vi.fn(),
  resetPassword: vi.fn(),
}))

vi.mock('../../server/authRepository', () => state)

const database = {} as Pool

function makeResponse() {
  let code = 200
  let body: unknown
  let headers: Record<string, string> = {}
  const response: AuthResponse = {
    status(nextCode) {
      code = nextCode
      return response
    },
    json(nextBody, nextHeaders = {}) {
      body = nextBody
      headers = nextHeaders
    },
  }
  return {
    response,
    get code() {
      return code
    },
    get body() {
      return body
    },
    get headers() {
      return headers
    },
  }
}

async function getCaptchaAnswer() {
  const result = createCaptcha()
  const match = result.prompt.match(/Quanto é (\d+) ([+-]) (\d+)\?/)
  if (!match) throw new Error('Unexpected captcha prompt')
  const answer =
    match[2] === '+' ? Number(match[1]) + Number(match[3]) : Number(match[1]) - Number(match[3])
  return { captchaToken: result.token, captchaAnswer: String(answer) }
}

beforeEach(() => {
  vi.clearAllMocks()
  state.registerUser.mockResolvedValue({
    user: { id: 'user-1', email: 'olive@example.com' },
    sessionToken: 'session-token',
  })
  state.findUserBySession.mockResolvedValue(null)
  state.requestPasswordReset.mockResolvedValue('reset-token')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('account HTTP boundary', () => {
  it.each([
    [9, 400],
    [10, 201],
    [200, 201],
    [201, 400],
  ])('enforces the shared registration password length: %s characters', async (length, status) => {
    const captcha = await getCaptchaAnswer()
    const password = 'x'.repeat(length)
    const result = makeResponse()
    await handleAuthRequest(
      {
        method: 'POST',
        path: '/api/auth/register',
        body: {
          email: 'olive@example.com',
          password,
          passwordConfirmation: password,
          ...captcha,
        },
        cookies: {},
      },
      result.response,
      database,
    )

    expect(result.code).toBe(status)
    if (status === 400) {
      expect(result.body).toEqual({ error: 'invalid' })
      expect(state.registerUser).not.toHaveBeenCalled()
      return
    }
    expect(state.registerUser).toHaveBeenCalledTimes(1)
  })

  it('registers without returning a password and establishes an HTTP-only session', async () => {
    const captcha = await getCaptchaAnswer()
    const result = makeResponse()
    await handleAuthRequest(
      {
        method: 'POST',
        path: '/api/auth/register',
        body: {
          email: 'olive@example.com',
          password: 'a-secure-password',
          passwordConfirmation: 'a-secure-password',
          ...captcha,
        },
        cookies: {},
      },
      result.response,
      database,
    )

    expect(result.code).toBe(201)
    expect(result.body).toEqual({
      user: { id: 'user-1', email: 'olive@example.com' },
      savedTrail: null,
    })
    expect(result.headers['Set-Cookie']).toContain('HttpOnly')
    expect(JSON.stringify(result.body)).not.toContain('a-secure-password')
  })

  it('requires a session before listing a private history', async () => {
    const result = makeResponse()
    await handleAuthRequest(
      { method: 'GET', path: '/api/trails', body: undefined, cookies: {} },
      result.response,
      database,
    )

    expect(result.code).toBe(401)
    expect(state.listUserTrails).not.toHaveBeenCalled()
  })

  it('uses the authenticated owner for paginated history reads', async () => {
    state.findUserBySession.mockResolvedValue({ id: 'user-1', email: 'olive@example.com' })
    state.listUserTrails.mockResolvedValue({
      trails: [],
      page: 2,
      pageSize: 5,
      total: 6,
      pageCount: 2,
    })
    const result = makeResponse()
    await handleAuthRequest(
      {
        method: 'GET',
        path: '/api/trails',
        query: '/api/trails?page=2&pageSize=5',
        body: undefined,
        cookies: { lamarr_session: 'session-token' },
      },
      result.response,
      database,
    )

    expect(result.code).toBe(200)
    expect(state.listUserTrails).toHaveBeenCalledWith(database, 'user-1', 2, 5)
  })

  it('delivers a production reset link without returning the bearer token to the requester', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('APP_ORIGIN', 'https://lamarr.example')
    vi.stubEnv('PASSWORD_RESET_DELIVERY_URL', 'https://mailer.example/reset')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 202 })))
    const captcha = await getCaptchaAnswer()
    const result = makeResponse()
    await handleAuthRequest(
      {
        method: 'POST',
        path: '/api/auth/password-reset/request',
        body: { email: 'olive@example.com', ...captcha },
        cookies: {},
      },
      result.response,
      database,
    )

    expect(result.code).toBe(200)
    expect(result.body).toEqual({
      message: 'Se existir uma conta com este email, enviaremos as instruções de recuperação.',
    })
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      'https://mailer.example/reset',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('https://lamarr.example/recuperar-senha?token=reset-token'),
      }),
    )
  })
})
