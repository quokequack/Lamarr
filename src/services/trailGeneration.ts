import type {
  ActivityDurationUnit,
  LearningActivity,
  LearningModule,
  LearningTrail,
  SkillLevel,
  TrailGenerationInput,
  TrailGenerationMetrics,
} from '../domain/learning'
import { validateLearningTrail } from '../domain/trailValidation'

import { TRAIL_PROMPT_VERSION, TRAIL_SCHEMA_VERSION } from '../domain/trailSchema'
export { TRAIL_PROMPT_VERSION, TRAIL_SCHEMA_VERSION }

export interface TrailGenerationResult {
  trail: LearningTrail
  metrics: TrailGenerationMetrics
}

export interface TrailGenerationOptions {
  generationVersion?: number
  signal?: AbortSignal
  requestId?: string
}

export class TrailGenerationError extends Error {
  constructor(
    message: string,
    readonly code: 'timeout' | 'unavailable' | 'incomplete' | 'invalid' | 'limit' | 'conflict',
  ) {
    super(message)
    this.name = 'TrailGenerationError'
  }
}

export function getTrailGenerationErrorMessage(error: unknown): string {
  const hasSpecificMessage =
    error instanceof TrailGenerationError && ['limit', 'conflict'].includes(error.code)
  if (hasSpecificMessage) {
    return error.message
  }

  if (error instanceof DOMException && error.name === 'AbortError')
    return 'A geração demorou mais que o esperado. Suas respostas continuam salvas; tente novamente.'

  if (error instanceof TrailGenerationError && error.code === 'timeout') {
    return 'A geração demorou mais que o esperado. Suas respostas continuam salvas; tente novamente.'
  }

  if (error instanceof TrailGenerationError && error.code === 'invalid') {
    return 'Recebemos uma trilha incompleta. Suas respostas continuam salvas; tente novamente.'
  }

  return 'Não foi possível gerar a trilha agora. Suas respostas continuam salvas; tente novamente.'
}

const levelNames: Record<SkillLevel, string> = {
  beginner: 'iniciante',
  intermediate: 'intermediário',
  advanced: 'avançado',
}

const currentLevelRank: Record<TrailGenerationInput['currentLevel'], number> = {
  never: 0,
  exposed: 0,
  beginner: 0,
  frequent: 1,
}

const targetLevelRank: Record<SkillLevel, number> = {
  beginner: 0,
  intermediate: 1,
  advanced: 2,
}

const outcomeNames: Record<TrailGenerationInput['expectedOutcome'], string> = {
  beginner: 'começar do zero',
  deepen: 'aprofundar os conhecimentos',
  specialize: 'chegar à especialização',
  fun: 'aprender por diversão',
  undecided: 'explorar o assunto com segurança',
}

function getGenerationEndpoint(): string | undefined {
  return import.meta.env.VITE_TRAIL_GENERATION_ENDPOINT
}

function createGenerationRequest(
  input: TrailGenerationInput,
  requestId?: string,
  generationVersion = 1,
) {
  return {
    promptVersion: TRAIL_PROMPT_VERSION,
    schemaVersion: TRAIL_SCHEMA_VERSION,
    requestId,
    generationVersion,
    input,
  }
}

function wait(milliseconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(resolve, milliseconds)
    signal?.addEventListener(
      'abort',
      () => {
        window.clearTimeout(timeout)
        reject(new TrailGenerationError('A geração demorou mais que o esperado.', 'timeout'))
      },
      { once: true },
    )
  })
}

function formatTopic(topic: string): string {
  return topic.trim().replace(/\s+/g, ' ')
}

function createId(input: TrailGenerationInput, generationVersion: number): string {
  const seed = `${input.learner.email}:${input.objective.topic}:${generationVersion}:${Date.now()}`
  const encoded = [...seed].reduce(
    (hash, character) => ((hash << 5) - hash + character.charCodeAt(0)) | 0,
    0,
  )
  return `trail-${Math.abs(encoded).toString(36)}`
}

function addDays(date: string, amount: number): string {
  const result = new Date(`${date}T00:00:00`)
  result.setDate(result.getDate() + amount)
  return result.toISOString().slice(0, 10)
}

function buildLevelProgression(input: TrailGenerationInput, count: number): SkillLevel[] {
  const start = Math.min(
    currentLevelRank[input.currentLevel],
    targetLevelRank[input.objective.targetLevel],
  )
  const target = targetLevelRank[input.objective.targetLevel]

  return Array.from({ length: count }, (_, index) => {
    const progress = count === 1 ? 1 : index / (count - 1)
    const rank = Math.round(start + (target - start) * progress)
    return (['beginner', 'intermediate', 'advanced'] as SkillLevel[])[rank]
  })
}

function createMaterials(input: TrailGenerationInput, moduleIndex: number) {
  const topic = encodeURIComponent(formatTopic(input.objective.topic))
  const freeMaterials = [
    {
      id: `material-${moduleIndex}-guide`,
      title: `Guia aberto para estudar ${formatTopic(input.objective.topic)}`,
      type: 'article' as const,
      url: `https://www.google.com/search?q=${topic}+guia+introdut%C3%B3rio`,
      author: 'Busca em fontes abertas',
      isFree: true,
    },
    {
      id: `material-${moduleIndex}-video`,
      title: `Aula em vídeo sobre ${formatTopic(input.objective.topic)}`,
      type: 'video' as const,
      url: `https://www.youtube.com/results?search_query=${topic}+aula`,
      author: 'YouTube',
      isFree: true,
    },
  ]

  if (input.learningPreferences.budget === 'free') {
    return freeMaterials
  }

  return [
    ...freeMaterials,
    {
      id: `material-${moduleIndex}-reference`,
      title: `Livro de referência: ${formatTopic(input.objective.topic)}`,
      type: 'book' as const,
      url: `https://books.google.com/books?q=${topic}`,
      author: 'Google Books',
      isFree: false,
    },
  ]
}

function activityDuration(
  totalMinutes: number,
  activityCount: number,
): { amount: number; unit: ActivityDurationUnit } {
  const minutes = Math.max(1, Math.round(totalMinutes / activityCount))
  if (minutes >= 60) {
    return { amount: Math.floor((minutes / 60) * 10) / 10, unit: 'hours' }
  }

  return { amount: minutes, unit: 'minutes' }
}

function createActivities(
  input: TrailGenerationInput,
  moduleIndex: number,
  moduleCount: number,
  totalMinutes: number,
): LearningActivity[] {
  const topic = formatTopic(input.objective.topic)
  const titles =
    input.learningPreferences.format === 'theoretical'
      ? [`Conceitos essenciais de ${topic}`, `Leitura guiada de ${topic}`, `Síntese de ${topic}`]
      : input.learningPreferences.format === 'practical'
        ? [`Primeiro exercício de ${topic}`, `Prática orientada de ${topic}`, `Desafio de ${topic}`]
        : [`Fundamentos de ${topic}`, `Prática aplicada de ${topic}`, `Revisão ativa de ${topic}`]
  const activityCount = moduleCount * titles.length
  const duration = activityDuration(
    Math.min(totalMinutes, input.availability.dailyStudyHours * 60 * activityCount),
    activityCount,
  )

  return titles.map((title, activityIndex) => ({
    id: `activity-${moduleIndex + 1}-${activityIndex + 1}`,
    title,
    description: `Estude usando ${input.learningPreferences.methods.join(', ')} e registre uma evidência do que você conseguiu fazer.`,
    duration,
    materials: createMaterials(input, moduleIndex + 1),
    scheduledDate: addDays(
      input.availability.startDate,
      Math.round(((moduleIndex * 3 + activityIndex) * 7) / input.availability.studyDaysPerWeek),
    ),
    completed: false,
  }))
}

function createLocalTrail(input: TrailGenerationInput, generationVersion: number): LearningTrail {
  const moduleCount = Math.min(6, Math.max(1, Math.ceil(input.availability.totalStudyHours / 8)))
  const levels = buildLevelProgression(input, moduleCount)
  const topic = formatTopic(input.objective.topic)
  const modules: LearningModule[] = levels.map((level, index) => ({
    id: `module-${index + 1}`,
    title: `${index + 1}. ${levelNames[level]} de ${topic}`,
    description: `Avance do seu nível atual até ${levelNames[level]}, com foco em ${outcomeNames[input.expectedOutcome]}.`,
    level,
    activities: createActivities(
      input,
      index,
      moduleCount,
      input.availability.totalStudyHours * 60,
    ),
  }))
  const now = new Date().toISOString()

  return {
    id: createId(input, generationVersion),
    title: `Trilha de ${topic}`,
    summary: `Um plano ${input.learningPreferences.format} para ${outcomeNames[input.expectedOutcome]}, distribuído em ${moduleCount} módulos e ajustado para ${input.availability.totalStudyHours} horas disponíveis.`,
    objective: input.objective,
    preferences: {
      dailyStudyHours: input.availability.dailyStudyHours,
      format: input.learningPreferences.format,
      methods: input.learningPreferences.methods,
      preferredPeriod: input.learningPreferences.preferredPeriod,
      availableResources: input.availableResources,
      budget: input.learningPreferences.budget,
    },
    duration: input.duration,
    schedule: input.availability,
    modules,
    status: 'ready',
    generationVersion,
    promptVersion: TRAIL_PROMPT_VERSION,
    createdAt: now,
    updatedAt: now,
  }
}

function assertValidTrail(trail: LearningTrail): LearningTrail {
  const errors = validateLearningTrail(trail)
  if (errors.length) {
    throw new TrailGenerationError(errors[0], 'invalid')
  }

  return trail
}

async function requestServerTrail(
  input: TrailGenerationInput,
  options: TrailGenerationOptions,
): Promise<TrailGenerationResult> {
  const startedAt = performance.now()
  const endpoint = getGenerationEndpoint()
  if (!endpoint) {
    throw new TrailGenerationError('O serviço de geração está indisponível.', 'unavailable')
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(
      createGenerationRequest(
        input,
        options.requestId ?? crypto.randomUUID(),
        options.generationVersion,
      ),
    ),
    signal: options.signal,
  })
  if (response.status === 409)
    throw new TrailGenerationError(
      'Este pedido já foi enviado e ainda não tem resultado disponível. Tentar novamente consulta o mesmo pedido, sem iniciar outra geração.',
      'conflict',
    )
  if (response.status === 429)
    throw new TrailGenerationError(
      'Você atingiu o limite diário de gerações. Tente novamente amanhã.',
      'limit',
    )
  if (!response.ok) {
    throw new TrailGenerationError('O serviço de geração não respondeu.', 'unavailable')
  }

  const payload = (await response.json()) as {
    trail?: LearningTrail
    metrics?: TrailGenerationMetrics
  }
  if (!payload.trail) {
    throw new TrailGenerationError('A resposta da geração veio incompleta.', 'incomplete')
  }

  return {
    trail: assertValidTrail(payload.trail),
    metrics: {
      durationMs: Math.round(performance.now() - startedAt),
      provider: 'server',
      promptVersion: TRAIL_PROMPT_VERSION,
      inputTokens: payload.metrics?.inputTokens,
      outputTokens: payload.metrics?.outputTokens,
    },
  }
}

export async function generateTrail(
  input: TrailGenerationInput,
  options: TrailGenerationOptions = {},
): Promise<TrailGenerationResult> {
  const startedAt = performance.now()
  const generationVersion = options.generationVersion ?? 1
  const endpoint = getGenerationEndpoint()
  if (endpoint) return requestServerTrail(input, options)
  const canUseDemo = import.meta.env.DEV && import.meta.env.VITE_TRAIL_DEMO === 'true'
  if (!canUseDemo)
    throw new TrailGenerationError('O serviço de geração está indisponível.', 'unavailable')
  await wait(180, options.signal)
  const trail = assertValidTrail(createLocalTrail(input, generationVersion))

  return {
    trail,
    metrics: {
      durationMs: Math.round(performance.now() - startedAt),
      provider: 'local-fallback',
      promptVersion: TRAIL_PROMPT_VERSION,
    },
  }
}
