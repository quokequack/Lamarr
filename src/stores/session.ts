import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import * as auth from '../services/auth'
import type { TrailSaveInput } from '../services/auth'

export interface SessionUser {
  id: string
  email: string
  displayName?: string
}

export type SessionStatus = 'unknown' | 'anonymous' | 'authenticated'

export const useSessionStore = defineStore('session', () => {
  const status = ref<SessionStatus>('unknown')
  const user = ref<SessionUser | null>(null)
  let restorePromise: Promise<void> | undefined

  const isAuthenticated = computed(() => status.value === 'authenticated')

  function setAuthenticated(nextUser: SessionUser) {
    user.value = nextUser
    status.value = 'authenticated'
  }

  function setAnonymous() {
    user.value = null
    status.value = 'anonymous'
  }

  function signOut() {
    setAnonymous()
  }

  async function restore(): Promise<void> {
    if (status.value !== 'unknown') return
    if (!restorePromise) {
      restorePromise = auth
        .restoreSession()
        .then((result) => {
          if (result.user) setAuthenticated(result.user)
          else setAnonymous()
        })
        .catch(() => setAnonymous())
        .finally(() => {
          restorePromise = undefined
        })
    }
    await restorePromise
  }

  async function register(input: {
    email: string
    password: string
    passwordConfirmation: string
    captchaToken: string
    captchaAnswer: string
    trail?: TrailSaveInput
  }) {
    const result = await auth.register(input)
    setAuthenticated(result.user)
    return result
  }

  async function login(input: {
    email: string
    password: string
    captchaToken: string
    captchaAnswer: string
  }) {
    const result = await auth.login(input)
    setAuthenticated(result.user)
    return result
  }

  async function logout() {
    await auth.logout()
    signOut()
  }

  return {
    status,
    user,
    isAuthenticated,
    restore,
    register,
    login,
    logout,
    setAuthenticated,
    setAnonymous,
    signOut,
  }
})
