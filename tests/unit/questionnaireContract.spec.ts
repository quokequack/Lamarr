import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import ObjectiveQuestionnaireForm from '../../src/components/questionnaire/ObjectiveQuestionnaireForm.vue'
import PreferenceQuestionnaireForm from '../../src/components/questionnaire/PreferenceQuestionnaireForm.vue'
import { generationInputSchema } from '../../src/domain/trailSchema'
import { useQuestionnaireStore } from '../../src/stores/questionnaire'
import { input } from '../fixtures/generation'

const vuetify = createVuetify({ components, directives })

beforeEach(() => {
  window.sessionStorage.clear()
  setActivePinia(createPinia())
})

describe('questionnaire form and API contract', () => {
  it('accepts the payload produced by both mounted forms with unused optional descriptions', async () => {
    const objective = mount(ObjectiveQuestionnaireForm, { global: { plugins: [vuetify] } })
    await objective.get('input[autocomplete="name"]').setValue('Olive')
    await objective.get('input[type="email"]').setValue('olive@example.com')
    await objective.get('input[aria-label="O que você quer aprender?"]').setValue('TypeScript')
    await objective.get('input[value="never"]').setValue(true)
    await objective.findAll('input[value="beginner"]')[1].setValue(true)
    await objective.get('input[type="date"]').setValue('2099-01-01')
    await objective.get('input[value="computer"]').setValue(true)
    await objective.get('input[value="balanced"]').setValue(true)
    await objective.get('input[value="false"]').setValue(true)
    await objective.get('input[value="free"]').setValue(true)
    await objective.get('form').trigger('submit')
    expect(objective.emitted('next')).toHaveLength(1)

    const preferences = mount(PreferenceQuestionnaireForm, { global: { plugins: [vuetify] } })
    preferences.getComponent(components.VSelect).vm.$emit('update:modelValue', 'lists')
    await preferences.get('input[value="false"]').setValue(true)
    await preferences.get('input[value="practice"]').setValue(true)
    await preferences.get('input[value="evening"]').setValue(true)
    await preferences.get('input[value="logic-and-data"]').setValue(true)
    await preferences.get('form').trigger('submit')
    await flushPromises()
    expect(preferences.emitted('next')).toHaveLength(1)

    const questionnaire = useQuestionnaireStore()
    expect(questionnaire.preferenceAnswers.musicType).toBe('')
    expect(questionnaire.confirmReview()).toBe(true)
    const payload = JSON.parse(JSON.stringify(questionnaire.generationInput))
    expect(payload.learningPreferences).not.toHaveProperty('musicType')
    expect(payload.learningPreferences).not.toHaveProperty('organizationOther')
    expect(payload.learningPreferences).not.toHaveProperty('methodOther')
    expect(payload.learningPreferences).not.toHaveProperty('projectOther')
    expect(generationInputSchema.safeParse(payload).success).toBe(true)
    objective.unmount()
    preferences.unmount()
  })

  it('retains selected descriptions and omits stale descriptions in the generation payload', () => {
    const questionnaire = useQuestionnaireStore()
    questionnaire.saveObjectiveAnswers({
      name: 'Olive',
      email: 'olive@example.com',
      objective: input.objective,
      currentLevel: input.currentLevel,
      expectedOutcome: input.expectedOutcome,
      duration: input.duration,
      startDate: input.availability.startDate,
      studyDaysPerWeek: 3,
      dailyStudyHours: 2,
      availableResources: ['computer'],
      preferences: { format: 'balanced', budget: 'free' },
      previousAttempts: false,
    })
    questionnaire.savePreferenceAnswers({
      organizationMethod: 'other',
      organizationOther: '  Quadro  ',
      listensToMusic: true,
      musicType: '  Instrumental  ',
      methods: ['other'],
      methodOther: '  Ensinar  ',
      preferredPeriod: 'evening',
      projectPreference: 'other',
      projectOther: '  Em grupo  ',
    })
    expect(questionnaire.generationInput?.learningPreferences).toMatchObject({
      organizationOther: 'Quadro',
      musicType: 'Instrumental',
      methodOther: 'Ensinar',
      projectOther: 'Em grupo',
    })
    expect(generationInputSchema.safeParse(questionnaire.generationInput).success).toBe(true)
    questionnaire.savePreferenceAnswers({
      organizationMethod: 'lists',
      listensToMusic: false,
      methods: ['practice'],
      projectPreference: 'creativity',
    })
    const serialized = JSON.parse(JSON.stringify(questionnaire.generationInput))
    expect(serialized.learningPreferences).not.toHaveProperty('musicType')
    expect(serialized.learningPreferences).not.toHaveProperty('organizationOther')
    expect(serialized.learningPreferences).not.toHaveProperty('methodOther')
    expect(serialized.learningPreferences).not.toHaveProperty('projectOther')
  })
})

describe('server preference validation', () => {
  it.each([
    [{ organizationMethod: 'other' }, 'organizationMethod'],
    [{ listensToMusic: true }, 'musicType'],
    [{ methods: ['other'] }, 'methods'],
    [{ projectPreference: 'other' }, 'projectPreference'],
  ])(
    'rejects an applicable description missing from a direct API request: %s',
    (selection, field) => {
      const result = generationInputSchema.safeParse({
        ...input,
        learningPreferences: { ...input.learningPreferences, ...selection },
      })
      expect(result.success).toBe(false)
      if (result.success) return
      expect(
        result.error.issues.some(
          (issue) => issue.path.join('.') === `learningPreferences.${field}`,
        ),
      ).toBe(true)
    },
  )

  it('normalizes optional blank fields without losing supplied nonblank descriptions', () => {
    const result = generationInputSchema.parse({
      ...input,
      learningPreferences: {
        ...input.learningPreferences,
        organizationOther: '',
        methodOther: ' ',
        projectOther: '',
        musicType: ' Instrumental ',
      },
    })
    expect(result.learningPreferences.organizationOther).toBeUndefined()
    expect(result.learningPreferences.methodOther).toBeUndefined()
    expect(result.learningPreferences.projectOther).toBeUndefined()
    expect(result.learningPreferences.musicType).toBe('Instrumental')
  })

  it('rejects whitespace descriptions when selected and rejects nontext optional values', () => {
    expect(
      generationInputSchema.safeParse({
        ...input,
        learningPreferences: {
          ...input.learningPreferences,
          listensToMusic: true,
          musicType: '  ',
        },
      }).success,
    ).toBe(false)
    expect(
      generationInputSchema.safeParse({
        ...input,
        learningPreferences: { ...input.learningPreferences, musicType: 123 },
      }).success,
    ).toBe(false)
  })
})
