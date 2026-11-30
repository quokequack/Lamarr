import type { LearningTrail, TrailGenerationInput } from '../../src/domain/learning'
export const input: TrailGenerationInput = {
  learner: { name: 'Olive', email: 'olive@example.com' },
  objective: { topic: 'TypeScript', outcome: 'deepen', targetLevel: 'intermediate' },
  currentLevel: 'beginner',
  expectedOutcome: 'deepen',
  duration: { amount: 4, unit: 'weeks' },
  availability: {
    startDate: '2099-01-01',
    endDate: '2099-01-29',
    studyDaysPerWeek: 3,
    dailyStudyHours: 2,
    totalStudyHours: 24,
  },
  availableResources: ['computer'],
  learningPreferences: {
    format: 'balanced',
    budget: 'free',
    organizationMethod: 'lists',
    listensToMusic: false,
    methods: ['practice', 'reading'],
    preferredPeriod: 'evening',
    projectPreference: 'logic-and-data',
  },
  previousAttempts: true,
}

export function createTrailFixture(answers: TrailGenerationInput, version: number): LearningTrail {
  return {
    id: `trail-fixture-${version}`,
    title: `Trilha de ${answers.objective.topic}`,
    summary: 'Estudo de tipos com exercícios e documentação oficial.',
    objective: answers.objective,
    duration: answers.duration,
    schedule: answers.availability,
    preferences: {
      ...answers.learningPreferences,
      dailyStudyHours: answers.availability.dailyStudyHours,
      availableResources: answers.availableResources,
    },
    modules: [
      {
        id: 'module-types',
        title: `Tipos de ${answers.objective.topic}`,
        description: 'Prática com tipos e funções.',
        level: answers.objective.targetLevel,
        activities: [
          {
            id: 'activity-types',
            title: 'Declarar variáveis e funções',
            description: 'Aplicar os tipos básicos em exemplos.',
            duration: { amount: 30, unit: 'minutes' },
            scheduledDate: answers.availability.startDate,
            completed: false,
            materials: [
              {
                id: 'material-handbook',
                title: 'TypeScript Handbook',
                type: 'article',
                url: 'https://www.typescriptlang.org/docs/handbook/',
                author: 'TypeScript',
                isFree: true,
              },
            ],
          },
        ],
      },
    ],
    status: 'ready',
    generationVersion: version,
    promptVersion: 'trail-v1.1.0',
    createdAt: '2026-11-30T12:00:00.000Z',
    updatedAt: '2026-11-30T12:00:00.000Z',
  }
}
