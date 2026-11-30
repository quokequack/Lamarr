<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AuthPageLayout from '../components/AuthPageLayout.vue'
import { getCaptcha } from '../services/auth'
import { useSessionStore } from '../stores/session'
import { useTrailsStore } from '../stores/trails'
import { useQuestionnaireStore } from '../stores/questionnaire'

const route = useRoute()
const router = useRouter()
const session = useSessionStore()
const trails = useTrailsStore()
const questionnaire = useQuestionnaireStore()
const email = ref(trails.registrationEmail ?? '')
const password = ref('')
const captchaToken = ref('')
const captchaPrompt = ref('')
const captchaAnswer = ref('')
const errorMessage = ref('')
const isSubmitting = ref(false)

onMounted(() => void refreshCaptcha())

async function refreshCaptcha() {
  try {
    const challenge = await getCaptcha()
    captchaToken.value = challenge.token
    captchaPrompt.value = challenge.prompt
    captchaAnswer.value = ''
  } catch {
    captchaPrompt.value = 'O captcha está indisponível. Tente novamente.'
  }
}

async function submitLogin() {
  errorMessage.value = ''
  isSubmitting.value = true
  try {
    await session.login({
      email: email.value,
      password: password.value,
      captchaToken: captchaToken.value,
      captchaAnswer: captchaAnswer.value,
    })
    if (trails.pendingTrail) {
      await trails.saveTrail(
        trails.pendingTrail,
        questionnaire.generationInput ?? undefined,
        trails.lastMetrics ?? undefined,
      )
      trails.clearRegistrationIntent()
    }
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/trilhas'
    await router.push(redirect)
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'unavailable'
    errorMessage.value =
      reason === 'invalid-credentials'
        ? 'Email ou senha incorretos.'
        : reason === 'captcha'
          ? 'A resposta do captcha expirou ou está incorreta.'
          : 'Não foi possível entrar agora.'
    await refreshCaptcha()
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <AuthPageLayout
    eyebrow="Entrar"
    title="Suas trilhas, no seu ritmo."
    description="Entre para recuperar suas trilhas salvas e continuar de onde parou."
  >
    <v-form class="login-form" @submit.prevent="submitLogin">
      <v-text-field
        v-model="email"
        label="Seu email"
        aria-label="Seu email"
        type="email"
        autocomplete="email"
        required
      />
      <v-text-field
        v-model="password"
        label="Senha"
        aria-label="Senha"
        type="password"
        autocomplete="current-password"
        required
      />
      <div class="captcha-row">
        <v-text-field
          v-model="captchaAnswer"
          :label="captchaPrompt || 'Captcha'"
          aria-label="Resposta do captcha"
          inputmode="numeric"
          required
        />
        <v-btn type="button" variant="text" @click="refreshCaptcha">Novo captcha</v-btn>
      </div>
      <v-alert v-if="errorMessage" type="error" variant="tonal" role="alert">
        {{ errorMessage }}
      </v-alert>
      <v-btn color="primary" type="submit" :loading="isSubmitting">Entrar</v-btn>
    </v-form>
    <template #actions>
      <v-btn variant="text" to="/cadastro"> Ainda não tenho cadastro </v-btn>
      <v-btn variant="text" to="/recuperar-senha"> Esqueci minha senha </v-btn>
    </template>
  </AuthPageLayout>
</template>

<style scoped>
.login-form {
  display: grid;
  gap: 1rem;
  margin-top: 2rem;
  max-width: 34rem;
}
</style>
