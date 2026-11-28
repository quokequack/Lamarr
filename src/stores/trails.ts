import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { LearningTrail, TrailGeneration, TrailGenerationMetrics } from '../domain/learning'

const STORAGE_KEY = 'lamarr:generated-trails'

interface StoredTrails {
  trails: LearningTrail[]
  lastMetrics?: TrailGenerationMetrics
  pendingTrailId?: string
  registrationEmail?: string
}

function readStoredTrails(): StoredTrails {
  if (typeof window === 'undefined') {
    return { trails: [] }
  }

  try {
    const stored = window.sessionStorage.getItem(STORAGE_KEY)
    return stored ? (JSON.parse(stored) as StoredTrails) : { trails: [] }
  } catch {
    return { trails: [] }
  }
}

function persistTrails(data: StoredTrails) {
  if (typeof window === 'undefined') {
    return
  }

  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch {
    // A storage quota or privacy restriction should not interrupt the result.
  }
}

export const useTrailsStore = defineStore('trails', () => {
  const storedTrails = readStoredTrails()
  const trails = ref<LearningTrail[]>(storedTrails.trails)
  const generation = ref<TrailGeneration>({ state: 'idle' })
  const lastMetrics = ref<TrailGenerationMetrics | null>(storedTrails.lastMetrics ?? null)
  const pendingTrailId = ref<string | null>(storedTrails.pendingTrailId ?? null)

  const registrationEmail = ref<string | null>(storedTrails.registrationEmail ?? null)

  const hasTrails = computed(() => trails.value.length > 0)
  const readyTrails = computed(() => trails.value.filter((trail) => trail.status === 'ready'))
  const currentTrail = computed(() => {
    if (!generation.value.trailId) {
      return readyTrails.value[0] ?? null
    }

    return trails.value.find((trail) => trail.id === generation.value.trailId) ?? null
  })
  const pendingTrail = computed(() =>
    pendingTrailId.value ? findTrail(pendingTrailId.value) : null,
  )

  function persist() {
    persistTrails({
      trails: trails.value,
      registrationEmail: registrationEmail.value ?? undefined,
      lastMetrics: lastMetrics.value ?? undefined,
      pendingTrailId: pendingTrailId.value ?? undefined,
    })
  }

  function addTrail(trail: LearningTrail) {
    trails.value = [trail, ...trails.value]
    generation.value = { state: 'ready', trailId: trail.id }
    persist()
  }

  function startGeneration() {
    generation.value = { state: 'generating', trailId: currentTrail.value?.id }
  }

  function failGeneration(errorMessage: string) {
    generation.value = { state: 'error', errorMessage, trailId: currentTrail.value?.id }
  }

  function recordMetrics(metrics: TrailGenerationMetrics) {
    lastMetrics.value = metrics
    persist()
  }

  function findTrail(trailId: string) {
    return trails.value.find((trail) => trail.id === trailId) ?? null
  }

  function prepareForRegistration(trailId: string) {
    if (!findTrail(trailId)) {
      return false
    }

    pendingTrailId.value = trailId
    persist()
    return true
  }

  function associatePendingTrail(email: string) {
    if (!pendingTrail.value || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return false
    registrationEmail.value = email.trim()
    persist()
    return true
  }

  function clearRegistrationIntent() {
    registrationEmail.value = null
    pendingTrailId.value = null
    persist()
  }

  function clear() {
    trails.value = []
    generation.value = { state: 'idle' }
    lastMetrics.value = null
    registrationEmail.value = null
    pendingTrailId.value = null

    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(STORAGE_KEY)
    }
  }

  return {
    trails,
    generation,
    hasTrails,
    readyTrails,
    currentTrail,
    lastMetrics,
    pendingTrailId,
    pendingTrail,
    registrationEmail,
    associatePendingTrail,
    addTrail,
    startGeneration,
    failGeneration,
    recordMetrics,
    findTrail,
    prepareForRegistration,
    clearRegistrationIntent,
    clear,
  }
})
