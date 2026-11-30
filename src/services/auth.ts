import type {
  LearningTrail,
  TrailGenerationInput,
  TrailGenerationMetrics,
} from '../domain/learning'

export interface CaptchaChallenge {
  token: string
  prompt: string
}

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

interface ApiErrorBody {
  error?: string
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, { credentials: 'same-origin', ...options })
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as ApiErrorBody
    throw new Error(body.error ?? 'unavailable')
  }
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

function post<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export function getCaptcha(): Promise<CaptchaChallenge> {
  return request('/api/auth/captcha')
}

export function restoreSession(): Promise<{ user: AuthUser | null }> {
  return request('/api/auth/session')
}

export function register(input: {
  email: string
  password: string
  passwordConfirmation: string
  captchaToken: string
  captchaAnswer: string
  trail?: TrailSaveInput
}): Promise<{ user: AuthUser; savedTrail: SavedTrail | null }> {
  return post('/api/auth/register', input)
}

export function login(input: {
  email: string
  password: string
  captchaToken: string
  captchaAnswer: string
}): Promise<{ user: AuthUser }> {
  return post('/api/auth/login', input)
}

export function logout(): Promise<void> {
  return post('/api/auth/logout', {})
}

export function requestPasswordReset(input: {
  email: string
  captchaToken: string
  captchaAnswer: string
}): Promise<{ message: string; resetToken?: string }> {
  return post('/api/auth/password-reset/request', input)
}

export function confirmPasswordReset(input: {
  token: string
  password: string
  passwordConfirmation: string
  captchaToken: string
  captchaAnswer: string
}): Promise<{ message: string }> {
  return post('/api/auth/password-reset/confirm', input)
}

export function saveTrail(input: TrailSaveInput): Promise<{ savedTrail: SavedTrail }> {
  return post('/api/trails', input)
}

export function listTrails(page = 1, pageSize = 10): Promise<TrailPage> {
  return request(`/api/trails?page=${page}&pageSize=${pageSize}`)
}

export function findTrail(id: string): Promise<SavedTrail> {
  return request(`/api/trails/${encodeURIComponent(id)}`)
}

export function deleteTrail(id: string): Promise<void> {
  return request(`/api/trails/${encodeURIComponent(id)}`, { method: 'DELETE' })
}
