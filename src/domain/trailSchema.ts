import { z } from 'zod'
import { validatePreferenceAnswers } from './questionnaire.js'

const text = z.string().trim().min(1).max(4000)
const optionalText = z.preprocess((value) => {
  const isBlankText = typeof value === 'string' && value.trim().length === 0
  if (isBlankText) return undefined
  return value
}, text.optional())
const date = z.iso.date()
const level = z.enum(['beginner', 'intermediate', 'advanced'])
const format = z.enum(['practical', 'theoretical', 'balanced'])
const budget = z.enum(['free', 'paid', 'both'])
const methods = z
  .array(z.enum(['reading', 'listening', 'watching', 'practice', 'writing', 'other']))
  .min(1)
  .max(6)
const period = z.enum(['morning', 'afternoon', 'evening', 'night'])
const objective = z.object({ topic: text, outcome: text, targetLevel: level })
const duration = z.object({
  amount: z.number().int().min(1).max(365),
  unit: z.enum(['days', 'weeks', 'months']),
})
const availability = z.object({
  startDate: date,
  endDate: date,
  studyDaysPerWeek: z.number().int().min(1).max(7),
  dailyStudyHours: z.number().min(0.5).max(12),
  totalStudyHours: z.number().positive().max(150000),
})

export const generationInputSchema = z.object({
  learner: z.object({ name: text, email: z.email() }),
  objective,
  currentLevel: z.enum(['never', 'exposed', 'beginner', 'frequent']),
  expectedOutcome: z.enum(['beginner', 'deepen', 'specialize', 'fun', 'undecided']),
  duration,
  availability,
  availableResources: z.array(text).min(1).max(20),
  previousAttempts: z.boolean(),
  learningPreferences: z
    .object({
      format,
      budget,
      organizationMethod: text,
      organizationOther: optionalText,
      listensToMusic: z.boolean(),
      musicType: optionalText,
      methods,
      methodOther: optionalText,
      preferredPeriod: period,
      projectPreference: text,
      projectOther: optionalText,
    })
    .superRefine((preferences, context) => {
      const errors = validatePreferenceAnswers(preferences)
      for (const [field, message] of Object.entries(errors)) {
        context.addIssue({ code: 'custom', path: [field], message })
      }
    }),
})

export const generatedContentSchema = z.object({
  title: text,
  summary: text,
  modules: z
    .array(
      z.object({
        id: text,
        title: text,
        description: text,
        level,
        activities: z
          .array(
            z.object({
              id: text,
              title: text,
              description: text,
              duration: z.object({
                amount: z.number().positive(),
                unit: z.enum(['minutes', 'hours']),
              }),
              scheduledDate: date,
              completed: z.literal(false),
              materials: z
                .array(
                  z.object({
                    id: text,
                    title: text,
                    type: z.enum(['book', 'video', 'article', 'podcast', 'file', 'other']),
                    url: z.url().refine((value) => /^https?:\/\//.test(value)),
                    author: text,
                    isFree: z.boolean(),
                  }),
                )
                .min(1)
                .max(10),
            }),
          )
          .min(1)
          .max(50),
      }),
    )
    .min(1)
    .max(12),
})

export const learningTrailSchema = generatedContentSchema.extend({
  id: text,
  objective,
  preferences: z.object({
    dailyStudyHours: z.number().positive(),
    format,
    methods,
    preferredPeriod: period,
    availableResources: z.array(text),
    budget,
  }),
  duration,
  schedule: availability,
  status: z.enum(['draft', 'ready', 'archived']),
  generationVersion: z.number().int().positive(),
  promptVersion: text,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})

export const TRAIL_PROMPT_VERSION = 'trail-v1.1.0'
export const TRAIL_SCHEMA_VERSION = 'trail-schema-v1'
