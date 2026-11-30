import { beforeEach, describe, expect, it, vi, afterEach } from 'vitest'
import { validateLearningTrail } from '../../src/domain/trailValidation'
import { TRAIL_PROMPT_VERSION, generateTrail } from '../../src/services/trailGeneration'
import { trailToPdfLines } from '../../src/services/trailPdf'

import { input } from '../fixtures/generation'

beforeEach(() => {
  window.sessionStorage.clear()
  vi.stubEnv('DEV', true)
  vi.stubEnv('VITE_TRAIL_DEMO', 'true')
  vi.stubEnv('VITE_TRAIL_GENERATION_ENDPOINT', '')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('trail generation service', () => {
  it('generates a coherent versioned trail from questionnaire answers', async () => {
    const result = await generateTrail(input, { generationVersion: 1 })

    expect(result.metrics.provider).toBe('local-fallback')
    expect(result.metrics.promptVersion).toBe(TRAIL_PROMPT_VERSION)
    expect(result.trail.generationVersion).toBe(1)
    expect(result.trail.modules).toHaveLength(3)
    expect(result.trail.modules[0].level).toBe('beginner')
    expect(result.trail.modules.at(-1)?.level).toBe('intermediate')
    expect(result.trail.modules.flatMap((module) => module.activities)).toHaveLength(9)
    expect(validateLearningTrail(result.trail)).toEqual([])
  })

  it('keeps regenerated versions distinct while preserving the input', async () => {
    const first = await generateTrail(input, { generationVersion: 1 })
    const second = await generateTrail(input, { generationVersion: 2 })

    expect(second.trail.id).not.toBe(first.trail.id)
    expect(second.trail.objective.topic).toBe(input.objective.topic)
    expect(second.trail.generationVersion).toBe(2)
  })
})

describe('trail PDF content', () => {
  it('includes the full schedule and material links as selectable text lines', async () => {
    const { trail } = await generateTrail(input)
    const lines = trailToPdfLines(trail)

    expect(lines).toContain('Trilha de TypeScript')
    expect(lines.some((line) => line.includes('Fundamentos de TypeScript'))).toBe(true)
    expect(lines.some((line) => line.includes('https://www.youtube.com'))).toBe(true)
  })
})

describe('server generation client', () => {
  it('reports unconfigured production generation instead of synthesizing an AI result', async () => {
    vi.stubEnv('DEV', false)
    await expect(generateTrail(input)).rejects.toMatchObject({ code: 'unavailable' })
  })
  it('validates successful responses and forwards cancellation and request identity', async () => {
    const local = await generateTrail(input)
    vi.stubEnv('VITE_TRAIL_GENERATION_ENDPOINT', '/api/generate-trail')
    const request = vi.fn().mockResolvedValue(new Response(JSON.stringify(local)))
    vi.stubGlobal('fetch', request)
    const controller = new AbortController()
    const result = await generateTrail(input, {
      signal: controller.signal,
      requestId: 'operation-1',
    })
    expect(result.metrics.provider).toBe('server')
    expect(request.mock.calls[0][1].signal).toBe(controller.signal)
    expect(JSON.parse(request.mock.calls[0][1].body).requestId).toBe('operation-1')
  })
  it.each([
    [429, {}, 'limit'],
    [409, {}, 'conflict'],
    [503, {}, 'unavailable'],
    [200, {}, 'incomplete'],
    [200, { trail: {} }, 'invalid'],
  ])('handles HTTP %s and invalid payloads', async (status, payload, code) => {
    vi.stubEnv('VITE_TRAIL_GENERATION_ENDPOINT', '/api/generate-trail')
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify(payload), { status })),
    )
    await expect(generateTrail(input)).rejects.toMatchObject({ code })
  })
})

describe('complete PDF export', () => {
  it('wraps unbroken URLs and includes the final material across multiple pages', async () => {
    const { buildPdf, wrapPdfLines } = await import('../../src/services/trailPdf')
    const longUrl = 'https://example.com/' + 'x'.repeat(400)
    const lines = [
      ...Array.from({ length: 160 }, (_, index) => `Activity ${index}`),
      longUrl,
      'FINAL MATERIAL',
    ]
    expect(wrapPdfLines(lines).every((line) => line.length <= 88)).toBe(true)
    const pdf = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = reject
      reader.readAsText(buildPdf(lines))
    })
    expect(pdf).toContain('/Count 4')
    expect(pdf).toContain('(FINAL MATERIAL) Tj')
    expect(pdf).toContain('(Activity 159) Tj')
    const offset = Number(pdf.match(/startxref\n(\d+)/)?.[1])
    expect(pdf.slice(offset, offset + 4)).toBe('xref')
  })
})
