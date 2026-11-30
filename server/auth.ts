import { z } from 'zod'
import { validateLearningTrail } from '../src/domain/trailValidation.js'
import { registrationSchema } from '../src/domain/registration.js'
import type {
  LearningTrail,
  TrailGenerationInput,
  TrailGenerationMetrics,
} from '../src/domain/learning.js'
import { createCaptcha, verifyCaptcha } from './captcha.js'
import {
  authenticateUser,
  deleteSession,
  deleteUserTrail,
  findUserBySession,
  findUserTrail,
  listUserTrails,
  registerUser,
  resetPassword,
  requestPasswordReset,
  saveUserTrail,
  type AuthUser,
  type TrailSaveInput,
} from './authRepository.js'
import type { Pool } from 'pg'

export interface AuthRequest {
  method: string
  path: string
  query?: string
  body: unknown
  cookies: Record<string, string>
}

export interface AuthResponse {
  status(code: number): AuthResponse
  json(body: unknown, headers?: Record<string, string>): void
}

const email = z.string().trim().email().max(320)
const password = z.string().min(10).max(200)
const captcha = z.object({
  captchaToken: z.string().min(1),
  captchaAnswer: z.string().min(1).max(20),
})
const trailSaveSchema = z.object({
  trail: z.unknown(),
  sourceQuestionnaire: z.unknown().optional(),
  generationMetrics: z.unknown().optional(),
})
const registerSchema = registrationSchema.extend({ trail: trailSaveSchema.optional() })
const loginSchema = z.object({ email, password }).extend(captcha.shape)
const resetRequestSchema = z.object({ email }).extend(captcha.shape)
const resetSchema = z
  .object({ token: z.string().min(1), password, passwordConfirmation: z.string() })
  .extend(captcha.shape)

const sessionCookie = 'lamarr_session'

function cookieOptions(maxAge: number): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  return `${sessionCookie}=__TOKEN__; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`
}

function setSessionCookie(token: string): string {
  return cookieOptions(30 * 24 * 60 * 60).replace('__TOKEN__', token)
}

function clearSessionCookie(): string {
  return cookieOptions(0).replace('__TOKEN__', '')
}

function userResponse(user: AuthUser) {
  return { id: user.id, email: user.email }
}

function isMatchingPassword(passwordConfirmation: string, value: string): boolean {
  return passwordConfirmation === value
}

function parsePage(url: string): { page: number; pageSize: number } {
  const query = new URL(url, 'http://localhost').searchParams
  const requestedPage = Number(query.get('page') ?? 1)
  const requestedPageSize = Number(query.get('pageSize') ?? 10)
  return {
    page: Number.isInteger(requestedPage) ? Math.max(1, requestedPage) : 1,
    pageSize: Number.isInteger(requestedPageSize)
      ? Math.min(20, Math.max(1, requestedPageSize))
      : 10,
  }
}

function parseTrail(input: z.infer<typeof trailSaveSchema>): TrailSaveInput | null {
  const errors = validateLearningTrail(input.trail)
  if (errors.length) return null
  return {
    trail: input.trail as LearningTrail,
    sourceQuestionnaire: input.sourceQuestionnaire as TrailGenerationInput | undefined,
    generationMetrics: input.generationMetrics as TrailGenerationMetrics | undefined,
  }
}

async function currentUser(request: AuthRequest, database: Pool): Promise<AuthUser | null> {
  return findUserBySession(database, request.cookies[sessionCookie])
}

async function requireUser(
  request: AuthRequest,
  response: AuthResponse,
  database: Pool,
): Promise<AuthUser | null> {
  const user = await currentUser(request, database)
  if (!user) {
    response.status(401).json({ error: 'unauthenticated' })
    return null
  }
  return user
}

function rejectInvalidCaptcha(response: AuthResponse): null {
  response.status(400).json({ error: 'captcha' })
  return null
}

function validateCaptchaOrReject(response: AuthResponse, token: string, answer: string): boolean {
  if (verifyCaptcha(token, answer)) return true
  rejectInvalidCaptcha(response)
  return false
}

function rejectPasswordConfirmation(response: AuthResponse): null {
  response.status(400).json({ error: 'password-confirmation' })
  return null
}

async function deliverPasswordReset(email: string, token: string): Promise<void> {
  const deliveryEndpoint = process.env.PASSWORD_RESET_DELIVERY_URL
  if (!deliveryEndpoint) {
    if (process.env.NODE_ENV === 'production')
      throw new Error('PASSWORD_RESET_DELIVERY_URL não configurada no servidor.')
    return
  }
  const resetUrl = new URL('/recuperar-senha', process.env.APP_ORIGIN ?? 'http://localhost:5173')
  resetUrl.searchParams.set('token', token)
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const deliverySecret = process.env.PASSWORD_RESET_DELIVERY_SECRET
  if (deliverySecret) headers.Authorization = `Bearer ${deliverySecret}`
  const delivery = await fetch(deliveryEndpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({ email, resetUrl: resetUrl.toString() }),
  })
  if (!delivery.ok) throw new Error('A entrega das instruções de recuperação falhou.')
}

function handleDatabaseError(response: AuthResponse, error: unknown): void {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  if (code === '23505') {
    response.status(409).json({ error: 'email-already-registered' })
    return
  }
  console.error('auth-operation-failed', { code: code || 'unknown' })
  response.status(503).json({ error: 'unavailable' })
}

async function handleRegister(
  request: AuthRequest,
  response: AuthResponse,
  database: Pool,
): Promise<void> {
  const parsed = registerSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'invalid' })
    return
  }
  if (!isMatchingPassword(parsed.data.passwordConfirmation, parsed.data.password)) {
    rejectPasswordConfirmation(response)
    return
  }
  if (!validateCaptchaOrReject(response, parsed.data.captchaToken, parsed.data.captchaAnswer))
    return
  const parsedTrail = parsed.data.trail ? parseTrail(parsed.data.trail) : null
  if (parsed.data.trail && !parsedTrail) {
    response.status(400).json({ error: 'invalid-trail' })
    return
  }
  const trail = parsedTrail ?? undefined
  try {
    const result = await registerUser(database, {
      email: parsed.data.email,
      password: parsed.data.password,
      trail,
    })
    response
      .status(201)
      .json(
        { user: userResponse(result.user), savedTrail: result.savedTrail ?? null },
        { 'Set-Cookie': setSessionCookie(result.sessionToken) },
      )
  } catch (error) {
    handleDatabaseError(response, error)
  }
}

async function handleLogin(
  request: AuthRequest,
  response: AuthResponse,
  database: Pool,
): Promise<void> {
  const parsed = loginSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'invalid' })
    return
  }
  if (!validateCaptchaOrReject(response, parsed.data.captchaToken, parsed.data.captchaAnswer))
    return
  try {
    const result = await authenticateUser(database, parsed.data.email, parsed.data.password)
    if (!result) {
      response.status(401).json({ error: 'invalid-credentials' })
      return
    }
    response
      .status(200)
      .json(
        { user: userResponse(result.user) },
        { 'Set-Cookie': setSessionCookie(result.sessionToken) },
      )
  } catch (error) {
    handleDatabaseError(response, error)
  }
}

async function handleResetRequest(
  request: AuthRequest,
  response: AuthResponse,
  database: Pool,
): Promise<void> {
  const parsed = resetRequestSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'invalid' })
    return
  }
  if (!validateCaptchaOrReject(response, parsed.data.captchaToken, parsed.data.captchaAnswer))
    return
  try {
    const token = await requestPasswordReset(database, parsed.data.email)
    if (token) await deliverPasswordReset(parsed.data.email, token)
    const body: { message: string; resetToken?: string } = {
      message: 'Se existir uma conta com este email, enviaremos as instruções de recuperação.',
    }
    if (token && process.env.NODE_ENV !== 'production') body.resetToken = token
    response.status(200).json(body)
  } catch (error) {
    handleDatabaseError(response, error)
  }
}

async function handleReset(
  request: AuthRequest,
  response: AuthResponse,
  database: Pool,
): Promise<void> {
  const parsed = resetSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'invalid' })
    return
  }
  if (!isMatchingPassword(parsed.data.passwordConfirmation, parsed.data.password)) {
    rejectPasswordConfirmation(response)
    return
  }
  if (!validateCaptchaOrReject(response, parsed.data.captchaToken, parsed.data.captchaAnswer))
    return
  try {
    if (!(await resetPassword(database, parsed.data.token, parsed.data.password))) {
      response.status(400).json({ error: 'invalid-reset-token' })
      return
    }
    response.status(200).json({ message: 'Senha atualizada. Entre novamente para continuar.' })
  } catch (error) {
    handleDatabaseError(response, error)
  }
}

async function handleTrailRequest(
  request: AuthRequest,
  response: AuthResponse,
  database: Pool,
): Promise<void> {
  const user = await requireUser(request, response, database)
  if (!user) return
  if (request.method === 'GET' && request.path === '/api/trails') {
    const { page, pageSize } = parsePage(request.query ?? request.path)
    response.status(200).json(await listUserTrails(database, user.id, page, pageSize))
    return
  }
  const trailId = request.path.match(/^\/api\/trails\/([^/]+)$/)?.[1]
  if (!trailId) {
    response.status(404).json({ error: 'not-found' })
    return
  }
  if (request.method === 'GET') {
    const trail = await findUserTrail(database, user.id, trailId)
    response.status(trail ? 200 : 404).json(trail ?? { error: 'not-found' })
    return
  }
  if (request.method === 'DELETE') {
    const deleted = await deleteUserTrail(database, user.id, trailId)
    response.status(deleted ? 204 : 404).json(deleted ? null : { error: 'not-found' })
    return
  }
  response.status(405).json({ error: 'method' })
}

async function handleTrailSave(
  request: AuthRequest,
  response: AuthResponse,
  database: Pool,
): Promise<void> {
  const user = await requireUser(request, response, database)
  if (!user) return
  const parsed = trailSaveSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'invalid' })
    return
  }
  const trail = parseTrail(parsed.data)
  if (!trail) {
    response.status(400).json({ error: 'invalid-trail' })
    return
  }
  try {
    response.status(201).json({ savedTrail: await saveUserTrail(database, user.id, trail) })
  } catch (error) {
    handleDatabaseError(response, error)
  }
}

export async function handleAuthRequest(
  request: AuthRequest,
  response: AuthResponse,
  database: Pool,
): Promise<void> {
  if (request.method === 'GET' && request.path === '/api/auth/captcha') {
    response.status(200).json(createCaptcha())
    return
  }
  if (request.method === 'GET' && request.path === '/api/auth/session') {
    const user = await currentUser(request, database)
    response.status(200).json({ user: user ? userResponse(user) : null })
    return
  }
  if (request.method === 'POST' && request.path === '/api/auth/register') {
    await handleRegister(request, response, database)
    return
  }
  if (request.method === 'POST' && request.path === '/api/auth/login') {
    await handleLogin(request, response, database)
    return
  }
  if (request.method === 'POST' && request.path === '/api/auth/logout') {
    await deleteSession(database, request.cookies[sessionCookie])
    response.status(204).json(null, { 'Set-Cookie': clearSessionCookie() })
    return
  }
  if (request.method === 'POST' && request.path === '/api/auth/password-reset/request') {
    await handleResetRequest(request, response, database)
    return
  }
  if (request.method === 'POST' && request.path === '/api/auth/password-reset/confirm') {
    await handleReset(request, response, database)
    return
  }
  if (request.method === 'POST' && request.path === '/api/trails') {
    await handleTrailSave(request, response, database)
    return
  }
  if (request.path.startsWith('/api/trails')) {
    await handleTrailRequest(request, response, database)
    return
  }
  response.status(404).json({ error: 'not-found' })
}

export { sessionCookie }
