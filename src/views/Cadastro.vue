<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AuthPageLayout from '../components/AuthPageLayout.vue'

import { useTrailsStore } from '../stores/trails'
import { useSessionStore } from '../stores/session'
import { useQuestionnaireStore } from '../stores/questionnaire'
import { getCaptcha } from '../services/auth'
import { registrationSchema, validateRegistration } from '../domain/registration'
import type { RegistrationErrors } from '../domain/registration'

const route = useRoute()
const router = useRouter()
const trails = useTrailsStore()
const session = useSessionStore()
const questionnaire = useQuestionnaireStore()
const email = ref(trails.registrationEmail ?? '')
const password = ref('')
const passwordConfirmation = ref('')
const captchaToken = ref('')
const captchaPrompt = ref('')
const captchaAnswer = ref('')
const registrationError = ref('')
const registrationMessage = ref('')
const isSubmitting = ref(false)
const hasSubmitted = ref(false)
const isCaptchaLoading = ref(false)
const captchaError = ref('')
const registrationInput = computed(() => ({
  email: email.value,
  password: password.value,
  passwordConfirmation: passwordConfirmation.value,
  captchaToken: captchaToken.value,
  captchaAnswer: captchaAnswer.value,
}))
const fieldErrors = computed<RegistrationErrors>(() => {
  if (!hasSubmitted.value) return {}
  return validateRegistration(registrationInput.value)
})
const cannotSubmit = computed(
  () => isSubmitting.value || isCaptchaLoading.value || !captchaToken.value,
)
const registrationErrorMessages: Record<string, string> = {
  'email-already-registered': 'Este email já tem uma conta. Entre para salvar sua trilha.',
  captcha: 'A resposta do captcha expirou ou está incorreta. Responda ao novo desafio.',
  'password-confirmation': 'As senhas precisam ser iguais.',
  invalid: 'Confira seu email, use uma senha de 10 a 200 caracteres e responda ao captcha.',
  'invalid-trail':
    'A trilha desta sessão está inválida e não pôde ser salva com o cadastro. Suas respostas e a trilha continuam preservadas.',
}
const trailIdFromRoute = computed(() =>
  typeof route.query.trailId === 'string' ? route.query.trailId : null,
)
const pendingTrail = computed(() => trails.pendingTrail)

onMounted(() => {
  if (trailIdFromRoute.value) {
    trails.prepareForRegistration(trailIdFromRoute.value)
  }
  void refreshCaptcha()
})

async function refreshCaptcha() {
  if (isCaptchaLoading.value) return
  isCaptchaLoading.value = true
  captchaToken.value = ''
  captchaAnswer.value = ''
  captchaPrompt.value = ''
  captchaError.value = ''
  try {
    const challenge = await getCaptcha()
    captchaToken.value = challenge.token
    captchaPrompt.value = challenge.prompt
  } catch {
    captchaError.value =
      'Não foi possível carregar o captcha. Clique em Novo captcha para tentar novamente.'
  } finally {
    isCaptchaLoading.value = false
  }
}

async function submitRegistration() {
  if (isSubmitting.value) return
  hasSubmitted.value = true
  registrationError.value = ''
  if (Object.keys(fieldErrors.value).length > 0) {
    registrationError.value = 'Revise os campos destacados antes de criar sua conta.'
    return
  }
  isSubmitting.value = true
  try {
    const result = await session.register({
      ...registrationSchema.parse(registrationInput.value),
      trail: pendingTrail.value
        ? {
            trail: pendingTrail.value,
            sourceQuestionnaire: questionnaire.generationInput ?? undefined,
            generationMetrics: trails.lastMetrics ?? undefined,
          }
        : undefined,
    })
    if (pendingTrail.value && !result.savedTrail) throw new Error('unavailable')
    if (pendingTrail.value) trails.clearRegistrationIntent()
    await router.push({ name: 'trilhas' })
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'unavailable'
    registrationError.value =
      registrationErrorMessages[reason] ??
      'Não foi possível criar sua conta agora. Tente novamente em instantes.'
    await refreshCaptcha()
  } finally {
    isSubmitting.value = false
  }
}

function preserveForSession() {
  registrationError.value = ''
  if (!trails.associatePendingTrail(email.value)) {
    registrationError.value = 'Informe um email válido para preservar a trilha.'
    return
  }
  registrationMessage.value = `A trilha “${pendingTrail.value?.title}” está preservada nesta sessão para o cadastro com ${email.value}.`
}
</script>

<template>
  <AuthPageLayout
    eyebrow="Cadastro"
    title="Comece guardando seu próximo passo."
    description="Seu resultado fica preservado nesta sessão e será salvo na sua conta ao concluir o cadastro."
  >
    <v-alert v-if="pendingTrail" type="success" variant="tonal" role="status">
      Trilha preparada para salvar: <strong>{{ pendingTrail.title }}</strong>
    </v-alert>
    <v-btn v-if="pendingTrail" variant="outlined" type="button" @click="preserveForSession">
      Preservar esta trilha
    </v-btn>

    <v-form class="registration-form" :disabled="isSubmitting" @submit.prevent="submitRegistration">
      <v-text-field
        v-model="email"
        label="Seu email"
        aria-label="Seu email"
        type="email"
        autocomplete="email"
        :error-messages="fieldErrors.email"
        required
      />
      <v-text-field
        v-model="password"
        label="Senha"
        aria-label="Senha"
        type="password"
        autocomplete="new-password"
        hint="Use pelo menos 10 caracteres."
        persistent-hint
        :error-messages="fieldErrors.password"
        required
      />
      <v-text-field
        v-model="passwordConfirmation"
        label="Confirme sua senha"
        aria-label="Confirme sua senha"
        type="password"
        autocomplete="new-password"
        :error-messages="fieldErrors.passwordConfirmation"
        required
      />
      <div class="captcha-row">
        <v-text-field
          v-model="captchaAnswer"
          :label="captchaPrompt || 'Captcha'"
          aria-label="Resposta do captcha"
          inputmode="numeric"
          :disabled="isCaptchaLoading || !captchaToken"
          :error-messages="fieldErrors.captchaAnswer || fieldErrors.captchaToken"
          required
        />
        <v-btn
          type="button"
          variant="text"
          :disabled="isSubmitting || isCaptchaLoading"
          :loading="isCaptchaLoading"
          @click="refreshCaptcha"
        >
          Novo captcha
        </v-btn>
      </div>
      <v-alert v-if="captchaError" type="error" variant="tonal" role="alert">
        {{ captchaError }}
      </v-alert>
      <v-alert v-if="registrationError" type="error" variant="tonal" role="alert">
        {{ registrationError }}
      </v-alert>
      <v-alert v-if="registrationMessage" type="info" variant="tonal" role="status">
        {{ registrationMessage }}
      </v-alert>
      <v-btn color="primary" type="submit" :loading="isSubmitting" :disabled="cannotSubmit">
        {{ pendingTrail ? 'Criar conta e salvar trilha' : 'Criar minha conta' }}
      </v-btn>
    </v-form>

    <template #actions>
      <v-btn variant="outlined" to="/login"> Já tenho cadastro </v-btn>
      <v-btn variant="text" to="/recuperar-senha"> Esqueci minha senha </v-btn>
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
