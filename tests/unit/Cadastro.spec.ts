import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import Cadastro from '../../src/views/Cadastro.vue'
import * as auth from '../../src/services/auth'
import { useTrailsStore } from '../../src/stores/trails'
import { useSessionStore } from '../../src/stores/session'
import { createTrailFixture, input } from '../fixtures/generation'

const vuetify = createVuetify({ components, directives })

beforeEach(() => {
  window.sessionStorage.clear()
  setActivePinia(createPinia())
  vi.spyOn(auth, 'getCaptcha').mockResolvedValue({ token: 'challenge', prompt: 'Quanto é 3 + 2?' })
  vi.spyOn(auth, 'register').mockResolvedValue({
    user: { id: 'user-1', email: 'olive@example.com' },
    savedTrail: null,
  })
})

afterEach(() => vi.restoreAllMocks())

async function mountRegistration() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/cadastro', component: { template: '<div />' } },
      { path: '/trilhas', name: 'trilhas', component: { template: '<div />' } },
    ],
  })
  await router.push('/cadastro')
  const wrapper = mount(Cadastro, { global: { plugins: [vuetify, router] } })
  await flushPromises()
  return { wrapper, router }
}

async function fillRegistration(wrapper: Awaited<ReturnType<typeof mountRegistration>>['wrapper']) {
  await wrapper.get('input[aria-label="Seu email"]').setValue('olive@example.com')
  await wrapper.get('input[aria-label="Senha"]').setValue('a-secure-password')
  await wrapper.get('input[aria-label="Confirme sua senha"]').setValue('a-secure-password')
  await wrapper.get('input[aria-label="Resposta do captcha"]').setValue('5')
}

describe('Cadastro', () => {
  it('explains a short password without sending a registration request or discarding the captcha', async () => {
    const { wrapper, router } = await mountRegistration()
    await fillRegistration(wrapper)
    await wrapper.get('input[aria-label="Senha"]').setValue('123456789')
    await wrapper.get('input[aria-label="Confirme sua senha"]').setValue('123456789')

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.text()).toContain('Use pelo menos 10 caracteres na senha.')
    expect(auth.register).not.toHaveBeenCalled()
    expect(auth.getCaptcha).toHaveBeenCalledTimes(1)
    expect(wrapper.get('input[aria-label="Resposta do captcha"]').element).toHaveProperty(
      'value',
      '5',
    )

    await wrapper.get('input[aria-label="Senha"]').setValue('1234567890')
    await wrapper.get('input[aria-label="Confirme sua senha"]').setValue('1234567890')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(auth.register).toHaveBeenCalledExactlyOnceWith({
      email: 'olive@example.com',
      password: '1234567890',
      passwordConfirmation: '1234567890',
      captchaToken: 'challenge',
      captchaAnswer: '5',
      trail: undefined,
    })
    expect(useSessionStore().isAuthenticated).toBe(true)
    expect(router.currentRoute.value.name).toBe('trilhas')
  })

  it('validates email, matching passwords and captcha answer before sending', async () => {
    const { wrapper } = await mountRegistration()
    await wrapper.get('input[aria-label="Seu email"]').setValue('invalid-email')
    await wrapper.get('input[aria-label="Senha"]').setValue('a-secure-password')
    await wrapper.get('input[aria-label="Confirme sua senha"]').setValue('another-password')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.text()).toContain('Informe um email válido.')
    expect(wrapper.text()).toContain('As senhas precisam ser iguais.')
    expect(wrapper.text()).toContain('Responda ao captcha.')
    expect(auth.register).not.toHaveBeenCalled()
  })

  it('prevents submission when the captcha failed to load and allows loading a new challenge', async () => {
    vi.mocked(auth.getCaptcha).mockRejectedValueOnce(new Error('unavailable'))
    const { wrapper } = await mountRegistration()
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('Não foi possível carregar o captcha.')

    const refresh = wrapper.findAll('button').find((button) => button.text() === 'Novo captcha')!
    await refresh.trigger('click')
    await flushPromises()

    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeUndefined()
    expect(wrapper.text()).toContain('Quanto é 3 + 2?')
    expect(wrapper.text()).not.toContain('Não foi possível carregar o captcha.')
  })

  it('sends a valid registration only once while it is in progress', async () => {
    let finish!: (result: Awaited<ReturnType<typeof auth.register>>) => void
    vi.mocked(auth.register).mockImplementation(() => new Promise((resolve) => (finish = resolve)))
    const { wrapper } = await mountRegistration()
    await fillRegistration(wrapper)
    await wrapper.get('form').trigger('submit')
    await wrapper.get('form').trigger('submit')

    expect(auth.register).toHaveBeenCalledTimes(1)
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('input[aria-label="Senha"]').attributes('disabled')).toBeDefined()
    finish({ user: { id: 'user-1', email: 'olive@example.com' }, savedTrail: null })
    await flushPromises()
  })

  it('explains an invalid pending trail and preserves it after the server rejects registration', async () => {
    const trails = useTrailsStore()
    const trail = createTrailFixture(input, 1)
    trails.addTrail(trail)
    trails.prepareForRegistration(trail.id)
    vi.mocked(auth.register).mockRejectedValueOnce(new Error('invalid-trail'))
    const { wrapper } = await mountRegistration()
    await fillRegistration(wrapper)
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.text()).toContain('A trilha desta sessão está inválida')
    expect(trails.pendingTrail?.id).toBe(trail.id)
    expect(auth.getCaptcha).toHaveBeenCalledTimes(2)
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeUndefined()
  })
})
