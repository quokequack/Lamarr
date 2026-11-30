import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type {
  LearningTrail,
  TrailGeneration,
  TrailGenerationInput,
  TrailGenerationMetrics,
} from '../domain/learning'
import * as trailApi from '../services/auth'
import type { SavedTrail } from '../services/auth'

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
  const savedTrails = ref<SavedTrail[]>([])
  const savedTrailsStatus = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const savedTrailsError = ref<string | null>(null)
  const savedTrailsPage = ref(1)
  const savedTrailsPageCount = ref(1)
  const savedTrailsTotal = ref(0)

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
    return (
      trails.value.find((trail) => trail.id === trailId) ??
      savedTrails.value.find((item) => item.id === trailId || item.trail.id === trailId)?.trail ??
      null
    )
  }

  async function loadSavedTrails(page = 1) {
    savedTrailsStatus.value = 'loading'
    savedTrailsError.value = null
    try {
      const result = await trailApi.listTrails(page)
      savedTrails.value = result.trails
      savedTrailsPage.value = result.page
      savedTrailsPageCount.value = Math.max(1, result.pageCount)
      savedTrailsTotal.value = result.total
      savedTrailsStatus.value = 'ready'
    } catch {
      savedTrailsStatus.value = 'error'
      savedTrailsError.value = 'Não foi possível carregar suas trilhas agora.'
    }
  }

  async function saveTrail(
    trail: LearningTrail,
    sourceQuestionnaire?: TrailGenerationInput,
    generationMetrics?: TrailGenerationMetrics,
  ) {
    const result = await trailApi.saveTrail({ trail, sourceQuestionnaire, generationMetrics })
    const existingIndex = savedTrails.value.findIndex(
      (item) => item.id === result.savedTrail.id || item.trail.id === result.savedTrail.trail.id,
    )
    if (existingIndex === -1) savedTrails.value = [result.savedTrail, ...savedTrails.value]
    else savedTrails.value[existingIndex] = result.savedTrail
    return result.savedTrail
  }

  async function loadSavedTrail(trailId: string) {
    const result = await trailApi.findTrail(trailId)
    const existingIndex = savedTrails.value.findIndex(
      (item) => item.id === result.id || item.trail.id === result.trail.id,
    )
    if (existingIndex === -1) savedTrails.value.push(result)
    else savedTrails.value[existingIndex] = result
    return result.trail
  }

  async function deleteSavedTrail(savedTrailId: string) {
    await trailApi.deleteTrail(savedTrailId)
    savedTrails.value = savedTrails.value.filter((item) => item.id !== savedTrailId)
    savedTrailsTotal.value = Math.max(0, savedTrailsTotal.value - 1)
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
    savedTrails,
    savedTrailsStatus,
    savedTrailsError,
    savedTrailsPage,
    savedTrailsPageCount,
    savedTrailsTotal,
    associatePendingTrail,
    addTrail,
    startGeneration,
    failGeneration,
    recordMetrics,
    findTrail,
    loadSavedTrails,
    saveTrail,
    loadSavedTrail,
    deleteSavedTrail,
    prepareForRegistration,
    clearRegistrationIntent,
    clear,
  }
})
