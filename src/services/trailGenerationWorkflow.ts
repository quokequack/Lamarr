import type {
  LearningTrail,
  TrailGeneration,
  TrailGenerationInput,
  TrailGenerationOperation,
} from '../domain/learning'
import {
  TrailGenerationError,
  generateTrail,
  getTrailGenerationErrorMessage,
} from './trailGeneration'

export interface TrailGenerationHost {
  generation: TrailGeneration
  prepareGeneration(input: TrailGenerationInput, sourceTrailId?: string): TrailGenerationOperation
  findTrail(trailId: string): LearningTrail | null
  startGeneration(): void
  addTrail(trail: LearningTrail, requestId?: string): void
  recordMetrics(metrics: Awaited<ReturnType<typeof generateTrail>>['metrics']): void
  failGeneration(message: string): void
}

const hostIsGenerating = new WeakSet<TrailGenerationHost>()

export async function generateTrailForSession(
  input: TrailGenerationInput,
  host: TrailGenerationHost,
  sourceTrailId?: string,
): Promise<LearningTrail> {
  const isGenerating = hostIsGenerating.has(host) || host.generation.state === 'generating'
  if (isGenerating) throw new TrailGenerationError('Já existe uma geração em andamento.', 'limit')

  const operation = host.prepareGeneration(input, sourceTrailId)
  const previousTrail = operation.trailId && host.findTrail(operation.trailId)
  if (previousTrail) {
    host.addTrail(previousTrail, operation.requestId)
    return previousTrail
  }

  hostIsGenerating.add(host)
  host.startGeneration()
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 60000)

  try {
    const result = await generateTrail(input, {
      generationVersion: operation.generationVersion,
      signal: controller.signal,
      requestId: operation.requestId,
    })
    host.addTrail(result.trail, operation.requestId)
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
