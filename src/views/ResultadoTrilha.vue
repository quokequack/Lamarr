<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { generateTrailForSession } from '../services/trailGenerationWorkflow'
import { downloadTrailPdf } from '../services/trailPdf'
import { useQuestionnaireStore } from '../stores/questionnaire'
import { useTrailsStore } from '../stores/trails'
import { useSessionStore } from '../stores/session'

const route = useRoute()
const router = useRouter()
const questionnaire = useQuestionnaireStore()
const trails = useTrailsStore()
const session = useSessionStore()
const saveMessage = ref('')

const trailId = computed(() =>
  typeof route.params.trailId === 'string' ? route.params.trailId : '',
)
const trail = computed(() => trails.findTrail(trailId.value))
const isGenerating = computed(() => trails.generation.state === 'generating')
const generationError = computed(() => trails.generation.errorMessage)
const isSaved = computed(() =>
  Boolean(trail.value && trails.savedTrails.some((item) => item.trail.id === trail.value?.id)),
)

onMounted(async () => {
  if (session.status === 'unknown') await session.restore()
  if (trail.value || !trailId.value || !session.isAuthenticated) return
  try {
    await trails.loadSavedTrail(trailId.value)
  } catch {
    // The missing-result state below is the user-facing response for an unauthorized or deleted trail.
  }
})

const formattedDates = computed(() => {
  if (!trail.value) {
    return null
  }

  const format = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long' })
  return {
    start: format.format(new Date(`${trail.value.schedule.startDate}T00:00:00`)),
    end: format.format(new Date(`${trail.value.schedule.endDate}T00:00:00`)),
  }
})

async function regenerate() {
  if (isGenerating.value) return
  const currentTrail = trail.value
  const input = questionnaire.generationInput
  if (!currentTrail || !input) {
    return
  }

  try {
    const nextTrail = await generateTrailForSession(input, trails, currentTrail.id)
    await router.replace({ name: 'resultado-trilha', params: { trailId: nextTrail.id } })
  } catch {
    // The workflow stores a user-facing error and keeps the previous version visible.
  }
}

function downloadPdf() {
  if (trail.value) {
    downloadTrailPdf(trail.value)
  }
}

async function saveCurrentTrail() {
  if (!trail.value) return
  try {
    await trails.saveTrail(
      trail.value,
      questionnaire.generationInput ?? undefined,
      trails.lastMetrics ?? undefined,
    )
    saveMessage.value = 'Trilha salva no seu histórico.'
  } catch {
    saveMessage.value = 'Não foi possível salvar a trilha agora.'
  }
}

function formatActivityDuration(duration: { amount: number; unit: string }) {
  return `${duration.amount} ${duration.unit}`
}
</script>

<template>
  <main class="trail-result-page">
    <v-container>
      <section v-if="!trail" class="result-missing" aria-labelledby="missing-title">
        <p class="section-label">Resultado indisponível</p>
        <h1 id="missing-title">Esta trilha não está mais nesta sessão.</h1>
        <p>Você pode responder ao questionário novamente para criar uma nova trilha.</p>
        <v-btn color="primary" to="/trilhas/nova">Criar nova trilha</v-btn>
      </section>

      <template v-else>
        <header class="result-header">
          <div>
            <p class="section-label">Sua trilha está pronta</p>
            <h1>{{ trail.title }}</h1>
            <p class="result-header__summary">{{ trail.summary }}</p>
          </div>
          <div class="result-header__actions">
            <v-btn
              color="primary"
              :loading="isGenerating"
              :disabled="isGenerating"
              @click="downloadPdf"
            >
              Baixar PDF
            </v-btn>
            <v-btn
              variant="outlined"
              :loading="isGenerating"
              :disabled="isGenerating"
              @click="regenerate"
            >
              Gerar novamente
            </v-btn>
            <v-btn
              v-if="session.isAuthenticated"
              variant="outlined"
              :disabled="isSaved"
              @click="saveCurrentTrail"
            >
              {{ isSaved ? 'Salva no histórico' : 'Salvar trilha' }}
            </v-btn>
          </div>
        </header>

        <v-alert v-if="saveMessage" type="info" variant="tonal" role="status">
          {{ saveMessage }}
        </v-alert>

        <v-alert v-if="isGenerating" type="info" variant="tonal" role="status" aria-live="polite">
          <div class="result-status">
            <v-progress-circular indeterminate size="22" width="2" />
            <span>Ajustando uma nova versão com as mesmas respostas...</span>
          </div>
        </v-alert>
        <v-alert v-if="generationError && !isGenerating" type="error" variant="tonal" role="alert">
          {{ generationError }}
        </v-alert>

        <section class="result-overview" aria-labelledby="overview-title">
          <h2 id="overview-title" class="sr-only">Resumo da trilha</h2>
          <div>
            <span>Período</span>
            <strong>{{ formattedDates?.start }} a {{ formattedDates?.end }}</strong>
          </div>
          <div>
            <span>Carga disponível</span>
            <strong>{{ trail.schedule.totalStudyHours }} horas</strong>
          </div>
          <div>
            <span>Módulos</span>
            <strong>{{ trail.modules.length }}</strong>
          </div>
          <div>
            <span>Versão</span>
            <strong>{{ trail.generationVersion }}</strong>
          </div>
        </section>

        <p v-if="trails.lastMetrics" class="result-metrics" aria-live="polite">
          Geração concluída em {{ (trails.lastMetrics.durationMs / 1000).toFixed(1) }}s.
        </p>

        <section class="modules" aria-labelledby="modules-title">
          <div class="section-heading">
            <div>
              <p class="section-label">Cronograma de estudo</p>
              <h2 id="modules-title">Seu caminho, passo a passo</h2>
            </div>
            <span class="module-count">{{ trail.modules.length }} módulos</span>
          </div>

          <article v-for="module in trail.modules" :key="module.id" class="module-card">
            <div class="module-card__heading">
              <div>
                <span class="module-card__level">{{ module.level }}</span>
                <h3>{{ module.title }}</h3>
              </div>
              <span>{{ module.activities.length }} atividades</span>
            </div>
            <p>{{ module.description }}</p>

            <ol class="activity-list">
              <li v-for="activity in module.activities" :key="activity.id" class="activity">
                <div class="activity__date">{{ activity.scheduledDate }}</div>
                <div class="activity__body">
                  <h4>{{ activity.title }}</h4>
                  <p>{{ activity.description }}</p>
                  <span class="activity__duration">{{
                    formatActivityDuration(activity.duration)
                  }}</span>
                  <ul class="material-list" aria-label="Materiais sugeridos">
                    <li v-for="material in activity.materials" :key="material.id">
                      <a v-if="material.url" :href="material.url" target="_blank" rel="noreferrer">
                        {{ material.title }}
                      </a>
                      <span v-else>{{ material.title }}</span>
                      <small>{{ material.isFree ? 'gratuito' : 'pago ou sob consulta' }}</small>
                    </li>
                  </ul>
                </div>
              </li>
            </ol>
          </article>
        </section>

        <section
          v-if="!session.isAuthenticated"
          class="result-next-step"
          aria-labelledby="next-step-title"
        >
          <div>
            <p class="section-label">Próximo passo</p>
            <h2 id="next-step-title">Quer encontrar esta trilha depois?</h2>
            <p>
              Crie uma conta na próxima etapa para salvar seu resultado e acompanhar seu progresso.
            </p>
          </div>
          <v-btn
            variant="outlined"
            :to="{ name: 'cadastro', query: { trailId: trail.id } }"
            @click="trails.prepareForRegistration(trail.id)"
          >
            Criar uma conta
          </v-btn>
        </section>
      </template>
    </v-container>
  </main>
</template>

<style scoped>
.trail-result-page {
  min-height: 70vh;
  padding-block: clamp(4rem, 8vw, 7rem);
}

.result-header,
.section-heading,
.module-card__heading,
.result-next-step {
  align-items: end;
  display: flex;
  gap: 2rem;
  justify-content: space-between;
}

h1 {
  font-size: clamp(3rem, 8vw, 7rem);
  letter-spacing: -0.08em;
  line-height: 0.9;
  margin: 2rem 0;
  max-width: 10ch;
}

h2,
h3,
h4,
p {
  margin-top: 0;
}

.result-header__summary {
  color: var(--lamarr-muted-light);
  line-height: 1.6;
  max-width: 44rem;
}

.result-header__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
}

.result-status {
  align-items: center;
  display: flex;
  gap: 0.75rem;
}

.result-overview {
  border-block: 1px solid rgba(23, 22, 21, 0.18);
  display: grid;
  gap: 1rem;
  grid-template-columns: repeat(4, 1fr);
  margin: 3rem 0 1rem;
  padding: 1.25rem 0;
}

.result-overview div {
  display: grid;
  gap: 0.35rem;
}

.result-overview span,
.module-card__level,
.module-count,
.result-metrics,
.activity__duration,
.material-list small {
  color: var(--lamarr-muted-light);
  font-size: 0.8rem;
}

.result-overview strong {
  font-size: 0.95rem;
}

.result-metrics {
  margin-bottom: 3rem;
}

.modules {
  display: grid;
  gap: 1.5rem;
}

.section-heading {
  align-items: end;
}

.section-heading h2 {
  margin: 0.5rem 0 0;
}

.module-card {
  background: rgb(var(--v-theme-surface));
  border: 1px solid rgba(23, 22, 21, 0.14);
  border-radius: 1rem;
  padding: clamp(1.25rem, 4vw, 2rem);
}

.module-card__heading {
  align-items: start;
}

.module-card__heading h3 {
  margin: 0.4rem 0 0;
}

.module-card > p {
  color: var(--lamarr-muted-light);
  line-height: 1.5;
  max-width: 48rem;
}

.activity-list {
  border-top: 1px solid rgba(23, 22, 21, 0.12);
  display: grid;
  gap: 1.25rem;
  list-style: none;
  margin: 1.5rem 0 0;
  padding: 1.5rem 0 0;
}

.activity {
  display: grid;
  gap: 1rem;
  grid-template-columns: 7rem 1fr;
}

.activity__date {
  color: var(--lamarr-muted-light);
  font-size: 0.8rem;
  padding-top: 0.2rem;
}

.activity__body h4 {
  margin-bottom: 0.5rem;
}

.activity__body p {
  color: var(--lamarr-muted-light);
  line-height: 1.5;
  margin-bottom: 0.5rem;
}

.material-list {
  display: grid;
  gap: 0.35rem;
  margin: 0.75rem 0 0;
  padding-left: 1.1rem;
}

.material-list li {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.material-list a {
  font-weight: 700;
}

.result-next-step {
  align-items: center;
  background: rgb(var(--v-theme-primary));
  border-radius: 1rem;
  color: rgb(var(--v-theme-surface));
  margin-top: 3rem;
  padding: clamp(1.5rem, 5vw, 3rem);
}

.result-next-step .section-label,
.result-next-step p {
  color: var(--lamarr-muted-dark);
}

.result-next-step h2 {
  margin: 0.5rem 0;
}

.result-next-step p {
  margin-bottom: 0;
}

.result-next-step :deep(.v-btn) {
  color: rgb(var(--v-theme-surface));
  flex-shrink: 0;
}

.result-missing {
  max-width: 40rem;
}

.result-missing h1 {
  max-width: 12ch;
}

.result-missing p:not(.section-label) {
  color: var(--lamarr-muted-light);
  line-height: 1.6;
}

.sr-only {
  height: 1px;
  margin: -1px;
  overflow: hidden;
  position: absolute;
  width: 1px;
  clip: rect(0, 0, 0, 0);
}

@media (max-width: 760px) {
  .result-header,
  .result-next-step {
    align-items: flex-start;
    flex-direction: column;
  }

  .result-overview {
    grid-template-columns: repeat(2, 1fr);
  }
}

@media (max-width: 500px) {
  .activity {
    grid-template-columns: 1fr;
  }

  .result-overview {
    grid-template-columns: 1fr 1fr;
  }
}
</style>
