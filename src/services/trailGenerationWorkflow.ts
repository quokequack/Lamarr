import type { LearningTrail, TrailGenerationInput } from '../domain/learning'
import {
  TrailGenerationError,
  generateTrail,
  getTrailGenerationErrorMessage,
} from './trailGeneration'

export interface TrailGenerationHost {
  readyTrails: readonly LearningTrail[]
  startGeneration(): void
  addTrail(trail: LearningTrail): void
  recordMetrics(metrics: Awaited<ReturnType<typeof generateTrail>>['metrics']): void
  failGeneration(message: string): void
}

const hostIsGenerating = new WeakSet<TrailGenerationHost>()

function nextGenerationVersion(trails: readonly LearningTrail[]): number {
  return Math.max(0, ...trails.map((trail) => trail.generationVersion)) + 1
}

export async function generateTrailForSession(
  input: TrailGenerationInput,
  host: TrailGenerationHost,
): Promise<LearningTrail> {
  if (hostIsGenerating.has(host))
    throw new TrailGenerationError('Já existe uma geração em andamento.', 'limit')

  hostIsGenerating.add(host)
  host.startGeneration()
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 60000)

  try {
    const result = await generateTrail(input, {
      generationVersion: nextGenerationVersion(host.readyTrails),
      signal: controller.signal,
      requestId: crypto.randomUUID(),
    })
    host.addTrail(result.trail)
    host.recordMetrics(result.metrics)
    return result.trail
  } catch (error) {
    host.failGeneration(getTrailGenerationErrorMessage(error))
    throw error
  } finally {
    hostIsGenerating.delete(host)
    window.clearTimeout(timeout)
  }
}
