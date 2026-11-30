import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useTrailsStore } from '../../src/stores/trails'
import { generateTrailForSession } from '../../src/services/trailGenerationWorkflow'
import { generateTrail } from '../../src/services/trailGeneration'
import { input } from '../fixtures/generation'

beforeEach(() => {
  window.sessionStorage.clear()
  setActivePinia(createPinia())
  vi.stubEnv('DEV', true)
  vi.stubEnv('VITE_TRAIL_DEMO', 'true')
  vi.stubEnv('VITE_TRAIL_GENERATION_ENDPOINT', '')
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
describe('shared generation workflow', () => {
  it('retains both versions and refuses a concurrent duplicate', async () => {
    const trails = useTrailsStore()
    const pending = generateTrailForSession(input, trails)
    await expect(generateTrailForSession(input, trails)).rejects.toMatchObject({ code: 'limit' })
    const first = await pending
    const second = await generateTrailForSession(input, trails, first.id)
    expect(trails.readyTrails.map((trail) => trail.id)).toEqual([second.id, first.id])
    expect(second.generationVersion).toBe(2)
    expect(trails.generation.state).toBe('ready')
  })
  it('keeps the old result and restores retry after failure', async () => {
    const trails = useTrailsStore()
    const first = await generateTrailForSession(input, trails)
    vi.stubEnv('VITE_TRAIL_GENERATION_ENDPOINT', '/api/generate-trail')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('aborted', 'AbortError')))
    await expect(generateTrailForSession(input, trails, first.id)).rejects.toThrow()
    expect(trails.findTrail(first.id)).toEqual(first)
    expect(trails.generation.errorMessage).toContain('demorou')
    vi.stubEnv('VITE_TRAIL_GENERATION_ENDPOINT', '')
    await expect(generateTrailForSession(input, trails, first.id)).resolves.toMatchObject({
      generationVersion: 2,
    })
  })

  it('sends only one HTTP request for concurrent submissions and reuses a completed result after reload', async () => {
    const result = await generateTrail(input)
    let finish!: (response: Response) => void
    const request = vi.fn(() => new Promise<Response>((resolve) => (finish = resolve)))
    vi.stubEnv('VITE_TRAIL_GENERATION_ENDPOINT', '/api/generate-trail')
    vi.stubGlobal('fetch', request)
    const trails = useTrailsStore()

    const pending = generateTrailForSession(input, trails)
    await expect(generateTrailForSession(input, trails)).rejects.toMatchObject({ code: 'limit' })
    expect(request).toHaveBeenCalledTimes(1)
    finish(new Response(JSON.stringify(result)))
    await pending

    expect(await generateTrailForSession(input, trails)).toEqual(result.trail)
    setActivePinia(createPinia())
    const reloaded = useTrailsStore()
    expect(await generateTrailForSession(input, reloaded)).toEqual(result.trail)
    expect(reloaded.readyTrails).toHaveLength(1)
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('preserves the request ID and version after a lost response and reload', async () => {
    const result = await generateTrail(input)
    const request = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Network connection lost'))
      .mockResolvedValueOnce(new Response(JSON.stringify(result)))
    vi.stubEnv('VITE_TRAIL_GENERATION_ENDPOINT', '/api/generate-trail')
    vi.stubGlobal('fetch', request)

    await expect(generateTrailForSession(input, useTrailsStore())).rejects.toThrow()
    setActivePinia(createPinia())
    const reloaded = useTrailsStore()
    await expect(generateTrailForSession(input, reloaded)).resolves.toEqual(result.trail)

    const bodies = request.mock.calls.map(([, options]) => JSON.parse(options.body))
    expect(bodies[1].requestId).toBe(bodies[0].requestId)
    expect(bodies[1].generationVersion).toBe(bodies[0].generationVersion)
    expect(reloaded.generation.state).toBe('ready')
  })

  it('uses distinct request IDs for changed answers and explicit regeneration, and reuses regeneration retries', async () => {
    const result = await generateTrail(input)
    const request = vi.fn().mockImplementation(async () => new Response(JSON.stringify(result)))
    vi.stubEnv('VITE_TRAIL_GENERATION_ENDPOINT', '/api/generate-trail')
    vi.stubGlobal('fetch', request)
    const trails = useTrailsStore()

    const first = await generateTrailForSession(input, trails)
    const changedInput = { ...input, learner: { ...input.learner, name: 'Olive revisado' } }
    await generateTrailForSession(changedInput, trails)
    await generateTrailForSession(input, trails, first.id)
    setActivePinia(createPinia())
    await generateTrailForSession(input, useTrailsStore(), first.id)

    const requestIds = request.mock.calls.map(([, options]) => JSON.parse(options.body).requestId)
    expect(requestIds).toHaveLength(3)
    expect(new Set(requestIds).size).toBe(3)
  })

  it('keeps checking the same request after HTTP 409 without starting a new operation', async () => {
    const request = vi.fn().mockImplementation(async () => new Response('{}', { status: 409 }))
    vi.stubEnv('VITE_TRAIL_GENERATION_ENDPOINT', '/api/generate-trail')
    vi.stubGlobal('fetch', request)
    const trails = useTrailsStore()

    await expect(generateTrailForSession(input, trails)).rejects.toMatchObject({ code: 'conflict' })
    await expect(generateTrailForSession(input, trails)).rejects.toMatchObject({ code: 'conflict' })

    const bodies = request.mock.calls.map(([, options]) => JSON.parse(options.body))
    expect(bodies[1].requestId).toBe(bodies[0].requestId)
    expect(trails.generation.errorMessage).toContain('sem iniciar outra geração')
  })
})
