import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { createVuetify } from 'vuetify'
import QuestionnaireReview from '../../src/components/questionnaire/QuestionnaireReview.vue'
import { useQuestionnaireStore } from '../../src/stores/questionnaire'
import { input } from '../fixtures/generation'

const vuetify = createVuetify({ components, directives })

beforeEach(() => {
  window.sessionStorage.clear()
  setActivePinia(createPinia())
  const questionnaire = useQuestionnaireStore()
  questionnaire.saveObjectiveAnswers({
    ...input.learner,
    objective: input.objective,
    currentLevel: input.currentLevel,
    expectedOutcome: input.expectedOutcome,
    duration: input.duration,
    startDate: input.availability.startDate,
    studyDaysPerWeek: input.availability.studyDaysPerWeek,
    dailyStudyHours: input.availability.dailyStudyHours,
    availableResources: input.availableResources,
    preferences: input.learningPreferences,
    previousAttempts: input.previousAttempts,
  })
  questionnaire.savePreferenceAnswers(input.learningPreferences)
  questionnaire.confirmReview()
})

describe('QuestionnaireReview generation controls', () => {
  it('keeps the generate button visible and disables generation, editing and restart while busy', async () => {
    const wrapper = mount(QuestionnaireReview, {
      props: { generationState: 'idle' },
      global: { plugins: [vuetify] },
    })
    const generate = wrapper
      .findAll('button')
      .find((button) => button.text() === 'Gerar minha trilha')!
    await generate.trigger('click')
    expect(wrapper.emitted('generate')).toHaveLength(1)

    await wrapper.setProps({ generationState: 'generating' })
    expect(generate.exists()).toBe(true)
    expect(generate.attributes('disabled')).toBeDefined()
    expect(wrapper.get('section').attributes('aria-busy')).toBe('true')
    for (const button of wrapper.findAll('button')) {
      expect(button.attributes('disabled')).toBeDefined()
      await button.trigger('click')
    }
    expect(wrapper.emitted('generate')).toHaveLength(1)
    expect(wrapper.emitted('restart')).toBeUndefined()
    expect(wrapper.emitted('editPreferences')).toBeUndefined()
    expect(wrapper.emitted('editObjectives')).toBeUndefined()

    await wrapper.setProps({ generationState: 'error', generationError: 'Falha de conexão.' })
    expect(generate.attributes('disabled')).toBeUndefined()
    const retry = wrapper.findAll('button').find((button) => button.text() === 'Tentar novamente')!
    await retry.trigger('click')
    expect(wrapper.emitted('generate')).toHaveLength(2)
  })

  it('requires confirming the review again before retrying changed answers', async () => {
    useQuestionnaireStore().saveObjectiveAnswers({ name: 'Olive revisado' })
    const wrapper = mount(QuestionnaireReview, {
      props: { generationState: 'error', generationError: 'Falha de conexão.' },
      global: { plugins: [vuetify] },
    })
    const retry = wrapper.findAll('button').find((button) => button.text() === 'Tentar novamente')!
    await retry.trigger('click')
    expect(retry.attributes('disabled')).toBeDefined()
    expect(wrapper.emitted('generate')).toBeUndefined()
    expect(wrapper.text()).not.toContain('Gerar minha trilha')
  })
})
