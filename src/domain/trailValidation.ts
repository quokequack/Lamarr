import type { LearningActivity, LearningTrail } from './learning.js'
import { learningTrailSchema } from './trailSchema.js'

function getActivityHours(activity: LearningActivity): number {
  if (activity.duration.unit === 'minutes') return activity.duration.amount / 60
  return activity.duration.amount
}

function validateSchedule(trail: LearningTrail): string[] {
  const errors: string[] = []
  const hoursByDate = new Map<string, number>()
  const datesByWeek = new Map<number, Set<string>>()
  const start = Date.parse(trail.schedule.startDate)
  for (const activity of trail.modules.flatMap((module) => module.activities)) {
    const outsideSchedule =
      activity.scheduledDate < trail.schedule.startDate ||
      activity.scheduledDate > trail.schedule.endDate
    if (outsideSchedule) errors.push('Atividade fora do período disponível.')
    hoursByDate.set(
      activity.scheduledDate,
      (hoursByDate.get(activity.scheduledDate) ?? 0) + getActivityHours(activity),
    )
    const week = Math.floor((Date.parse(activity.scheduledDate) - start) / 604800000)
    const dates = datesByWeek.get(week) ?? new Set<string>()
    dates.add(activity.scheduledDate)
    datesByWeek.set(week, dates)
  }
  const exceedsDailyHours = [...hoursByDate.values()].some(
    (hours) => hours > trail.schedule.dailyStudyHours + 0.01,
  )
  if (exceedsDailyHours) errors.push('A carga diária excede a disponibilidade.')
  const exceedsStudyDays = [...datesByWeek.values()].some(
    (dates) => dates.size > trail.schedule.studyDaysPerWeek,
  )
  if (exceedsStudyDays) errors.push('O cronograma excede os dias de estudo por semana.')
  const totalHours = [...hoursByDate.values()].reduce((total, hours) => total + hours, 0)
  if (totalHours > trail.schedule.totalStudyHours + 0.1)
    errors.push('A carga das atividades excede a disponibilidade informada.')
  return errors
}

export function validateLearningTrail(value: unknown): string[] {
  const parsed = learningTrailSchema.safeParse(value)
  if (!parsed.success) return ['A resposta da trilha não corresponde ao contrato.']
  const trail = parsed.data
  const errors = validateSchedule(trail)
  const materials = trail.modules.flatMap((module) =>
    module.activities.flatMap((activity) => activity.materials),
  )
  const hasPaidMaterialInFreeTrail =
    trail.preferences.budget === 'free' && materials.some((material) => !material.isFree)
  if (hasPaidMaterialInFreeTrail) errors.push('Material pago em trilha gratuita.')
  const ranks = { beginner: 0, intermediate: 1, advanced: 2 }
  const levels = trail.modules.map((module) => ranks[module.level])
  const regresses = levels.some((level, index) => index > 0 && level < levels[index - 1])
  if (regresses) errors.push('A progressão dos módulos não pode regredir.')
  if (trail.modules[trail.modules.length - 1]?.level !== trail.objective.targetLevel)
    errors.push('A trilha precisa alcançar o nível desejado.')
  return errors
}
