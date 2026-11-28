import type { TrailGenerationInput } from '../../src/domain/learning'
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
