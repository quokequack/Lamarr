<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import AuthPageLayout from '../components/AuthPageLayout.vue'

import { useTrailsStore } from '../stores/trails'

const route = useRoute()
const trails = useTrailsStore()
const email = ref(trails.registrationEmail ?? '')
const registrationMessage = ref('')
const trailIdFromRoute = computed(() =>
  typeof route.query.trailId === 'string' ? route.query.trailId : null,
)
const pendingTrail = computed(() => trails.pendingTrail)

onMounted(() => {
  if (trailIdFromRoute.value) {
    trails.prepareForRegistration(trailIdFromRoute.value)
  }
})

function submitRegistration() {
  if (!pendingTrail.value || !trails.associatePendingTrail(email.value)) {
    return
  }

  registrationMessage.value = `A trilha “${pendingTrail.value.title}” está preservada nesta sessão para o cadastro com ${email.value}.`
}
</script>

<template>
  <AuthPageLayout
    eyebrow="Cadastro"
    title="Comece guardando seu próximo passo."
    description="Seu resultado fica preservado nesta sessão e será associado ao cadastro quando a autenticação estiver disponível."
  >
    <v-alert v-if="pendingTrail" type="success" variant="tonal" role="status">
      Trilha preparada para salvar: <strong>{{ pendingTrail.title }}</strong>
    </v-alert>

    <v-form v-if="pendingTrail" class="registration-form" @submit.prevent="submitRegistration">
      <v-text-field
        v-model="email"
        label="Seu email"
        aria-label="Seu email"
        type="email"
        required
      />
      <v-btn color="primary" type="submit">Preservar esta trilha</v-btn>
      <v-alert v-if="registrationMessage" type="info" variant="tonal" role="status">
        {{ registrationMessage }}
      </v-alert>
    </v-form>

    <template #actions>
      <v-btn variant="outlined" to="/login"> Já tenho cadastro </v-btn>
      <v-btn variant="text" to="/"> Voltar para o início </v-btn>
    </template>
  </AuthPageLayout>
</template>

<style scoped>
.registration-form {
  display: grid;
  gap: 1rem;
  margin-top: 2rem;
  max-width: 34rem;
}
</style>
