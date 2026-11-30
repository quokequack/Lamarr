import { createHash } from 'node:crypto'
import { z } from 'zod'
import {
  generationInputSchema,
  TRAIL_PROMPT_VERSION,
  TRAIL_SCHEMA_VERSION,
} from '../src/domain/trailSchema.js'
import { calculateEndDate, calculateTotalStudyHours } from '../src/domain/questionnaire.js'
import { generateWithAI, GenerationProviderError } from './generation.js'
import { getPostgresDatabase } from './database.js'
import { reserveGeneration, completeGeneration } from './generationRepository.js'
import type { StoredGeneration } from './generationRepository.js'
import { recordOperation } from './telemetry.js'

export interface GenerationRequest {
  method: string
  ip: string
  headers: Record<string, string | undefined>
  get(name: string): string | undefined
  body: unknown
  signal?: AbortSignal
}
export interface GenerationResponse {
  status(code: number): GenerationResponse
  json(body: unknown): void
}
const requestSchema = z.object({
  requestId: z.uuid(),
  promptVersion: z.literal(TRAIL_PROMPT_VERSION),
  schemaVersion: z.literal(TRAIL_SCHEMA_VERSION),
  input: generationInputSchema,
})

function getFailureReason(error: unknown): string {
  if (error instanceof GenerationProviderError) return error.reason
  if (error instanceof DOMException) return error.name
  if (error && typeof error === 'object' && 'code' in error) {
    const isDatabaseTimeout = ['55P03', '57014', 'GENERATION_RESERVATION_TIMEOUT'].includes(
      String(error.code),
    )
    if (isDatabaseTimeout) return 'database-timeout'
  }
  return 'operation-failed'
}

export async function generateTrail(
  request: GenerationRequest,
  response: GenerationResponse,
): Promise<void> {
  if (request.method !== 'POST') {
    response.status(405).json({ error: 'method' })
    return
  }
  // Account authentication is a future feature; never grant a larger quota from an unverified header.
  if (request.get('Authorization')) {
    response.status(401).json({ error: 'unsupported-auth' })
    return
  }
  const oversized =
    Number(request.headers['content-length'] ?? 0) > 32000 ||
    Buffer.byteLength(JSON.stringify(request.body ?? '')) > 32000
  if (oversized) {
    response.status(413).json({ error: 'size' })
    return
  }
  const parsed = requestSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'invalid' })
    return
  }
  const { input, requestId } = parsed.data
  if (input.availability.startDate < new Date().toISOString().slice(0, 10)) {
    response.status(400).json({ error: 'past-date' })
    return
  }
  input.availability.endDate = calculateEndDate(input.availability.startDate, input.duration)
  input.availability.totalStudyHours = calculateTotalStudyHours(
    input.availability.startDate,
    input.duration,
    input.availability.dailyStudyHours,
    input.availability.studyDaysPerWeek,
  )
  const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex')
  const startedAt = Date.now()
  let stage = 'database-admission'
  try {
    request.signal?.throwIfAborted()
    const database = getPostgresDatabase()
    const admission = await reserveGeneration(database, {
      identity: `ip:${request.ip}`,
      limit: 5,
      globalLimit: Number(process.env.GLOBAL_DAILY_GENERATION_LIMIT ?? 100),
      requestId,
      fingerprint,
    })
    recordOperation('generation.admitted', {
      requestId,
      status: admission.status,
      stage,
      durationMs: Date.now() - startedAt,
    })
    if (admission.status !== 201) {
      let body: unknown = { error: 'limit-or-duplicate' }
      if (admission.status === 200) body = admission.result
      response.status(admission.status).json(body)
      return
    }
    stage = 'provider'
    request.signal?.throwIfAborted()
    const key = process.env.OPENAI_API_KEY
    if (!key) throw new Error('OPENAI_API_KEY não configurada no servidor.')
    const generated = await generateWithAI(input, admission.version, key, fetch, {
      signal: request.signal,
      requestId,
    })
    stage = 'database-result'
    const result: StoredGeneration = {
      trail: generated.trail,
      metrics: {
        durationMs: Date.now() - startedAt,
        provider: 'server',
        promptVersion: TRAIL_PROMPT_VERSION,
        ...generated.usage,
      },
    }
    await completeGeneration(database, admission.reservation, result)
    recordOperation('generation.completed', {
      requestId,
      status: 200,
      durationMs: Date.now() - startedAt,
      ...generated.usage,
    })
    response.status(200).json(result)
  } catch (error) {
    recordOperation('generation.failed', {
      requestId,
      stage,
      status: 503,
      reason: getFailureReason(error),
      durationMs: Date.now() - startedAt,
    })
    response.status(503).json({ error: 'unavailable' })
  }
}
