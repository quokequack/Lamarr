import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useTrailsStore } from '../../src/stores/trails'
import { generateTrailForSession } from '../../src/services/trailGenerationWorkflow'
import { input } from '../fixtures/generation'

beforeEach(() => {
  window.sessionStorage.clear()
  setActivePinia(createPinia())
  vi.stubEnv('DEV', true)
  vi.stubEnv('VITE_TRAIL_DEMO', 'true')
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
    const second = await generateTrailForSession(input, trails)
    expect(trails.readyTrails.map((trail) => trail.id)).toEqual([second.id, first.id])
    expect(second.generationVersion).toBe(2)
    expect(trails.generation.state).toBe('ready')
  })
  it('keeps the old result and restores retry after failure', async () => {
    const trails = useTrailsStore()
    const first = await generateTrailForSession(input, trails)
    vi.stubEnv('VITE_TRAIL_GENERATION_ENDPOINT', '/api/generate-trail')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('aborted', 'AbortError')))
    await expect(generateTrailForSession(input, trails)).rejects.toThrow()
    expect(trails.findTrail(first.id)).toEqual(first)
    expect(trails.generation.errorMessage).toContain('demorou')
    vi.stubEnv('VITE_TRAIL_GENERATION_ENDPOINT', '')
    await expect(generateTrailForSession(input, trails)).resolves.toMatchObject({
      generationVersion: 2,
    })
  })
})
