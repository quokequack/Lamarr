<script setup lang="ts">
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useTrailsStore } from '../stores/trails'
import { useSessionStore } from '../stores/session'

const trails = useTrailsStore()
const session = useSessionStore()
const router = useRouter()

onMounted(() => void trails.loadSavedTrails())

async function removeTrail(id: string, title: string) {
  if (!window.confirm(`Excluir a trilha “${title}”? Esta ação não pode ser desfeita.`)) return
  await trails.deleteSavedTrail(id)
}

async function signOut() {
  await session.logout()
  await router.push({ name: 'login' })
}
</script>

<template>
  <v-container class="trails-page">
    <div class="trails-page__header">
      <div>
        <p class="section-label">Área autenticada</p>
        <h1>Suas trilhas</h1>
        <p v-if="session.user" class="account-email">{{ session.user.email }}</p>
      </div>
      <div class="trails-page__actions">
        <v-btn color="primary" to="/trilhas/nova"> Nova trilha </v-btn>
        <v-btn variant="text" @click="signOut">Sair</v-btn>
      </div>
    </div>

    <v-card v-if="trails.savedTrailsStatus === 'loading'" class="empty-state" variant="outlined">
      <v-progress-circular indeterminate color="primary" />
      <h2>Carregando suas trilhas...</h2>
    </v-card>

    <v-card v-else-if="trails.savedTrailsStatus === 'error'" class="empty-state" variant="outlined">
      <v-icon icon="mdi-alert-circle-outline" size="48" />
      <h2>Não foi possível carregar seu histórico.</h2>
      <v-btn color="primary" @click="trails.loadSavedTrails(trails.savedTrailsPage)">
        Tentar novamente
      </v-btn>
    </v-card>

    <v-card v-else-if="!trails.savedTrails.length" class="empty-state" variant="outlined">
      <v-icon icon="mdi-map-marker-path" size="48" />
      <h2>Você ainda não tem trilhas salvas.</h2>
      <p>Comece contando o que quer aprender.</p>
      <v-btn color="primary" to="/trilhas/nova"> Criar primeira trilha </v-btn>
    </v-card>

    <template v-else>
      <v-list lines="two">
        <v-list-item v-for="savedTrail in trails.savedTrails" :key="savedTrail.id">
          <template #title>
            <router-link :to="{ name: 'resultado-trilha', params: { trailId: savedTrail.id } }">
              {{ savedTrail.trail.title }}
            </router-link>
          </template>
          <template #subtitle>
            {{ savedTrail.trail.summary }}
          </template>
          <template #append>
            <v-btn
              icon="mdi-delete-outline"
              variant="text"
              :aria-label="`Excluir ${savedTrail.trail.title}`"
              @click="removeTrail(savedTrail.id, savedTrail.trail.title)"
            />
          </template>
        </v-list-item>
      </v-list>
      <div
        v-if="trails.savedTrailsPageCount > 1"
        class="pagination"
        aria-label="Paginação do histórico"
      >
        <v-btn
          variant="outlined"
          :disabled="trails.savedTrailsPage <= 1"
          @click="trails.loadSavedTrails(trails.savedTrailsPage - 1)"
        >
          Anterior
        </v-btn>
        <span>Página {{ trails.savedTrailsPage }} de {{ trails.savedTrailsPageCount }}</span>
        <v-btn
          variant="outlined"
          :disabled="trails.savedTrailsPage >= trails.savedTrailsPageCount"
          @click="trails.loadSavedTrails(trails.savedTrailsPage + 1)"
        >
          Próxima
        </v-btn>
      </div>
    </template>
  </v-container>
</template>

<style scoped>
.trails-page {
  min-height: 70vh;
  padding-block: clamp(4rem, 10vw, 8rem);
}

.trails-page__header {
  align-items: end;
  display: flex;
  justify-content: space-between;
  gap: 2rem;
  margin-bottom: 4rem;
}

.trails-page__actions,
.pagination {
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
}

.account-email {
  color: var(--lamarr-muted-light);
  margin-top: 1rem;
}

.pagination {
  justify-content: center;
  margin-top: 2rem;
}

h1 {
  font-size: clamp(3rem, 8vw, 7rem);
  letter-spacing: -0.08em;
  line-height: 0.9;
  margin: 2rem 0 0;
}

.empty-state {
  align-items: flex-start;
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  padding: clamp(2rem, 6vw, 5rem);
}

.empty-state h2,
.empty-state p {
  margin: 0;
}

.empty-state p {
  color: rgb(var(--v-theme-secondary));
}

@media (max-width: 600px) {
  .trails-page__header {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>
