<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AuthPageLayout from '../components/AuthPageLayout.vue'
import { confirmPasswordReset, getCaptcha, requestPasswordReset } from '../services/auth'

const route = useRoute()
const router = useRouter()
const email = ref('')
const token = ref(typeof route.query.token === 'string' ? route.query.token : '')
const password = ref('')
const passwordConfirmation = ref('')
const captchaToken = ref('')
const captchaPrompt = ref('')
const captchaAnswer = ref('')
const message = ref('')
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

async function submit() {
  errorMessage.value = ''
  message.value = ''
  isSubmitting.value = true
  try {
    if (token.value) {
      const result = await confirmPasswordReset({
        token: token.value,
        password: password.value,
        passwordConfirmation: passwordConfirmation.value,
        captchaToken: captchaToken.value,
        captchaAnswer: captchaAnswer.value,
      })
      message.value = result.message
      await router.push('/login')
      return
    }
    const result = await requestPasswordReset({
      email: email.value,
      captchaToken: captchaToken.value,
      captchaAnswer: captchaAnswer.value,
    })
    message.value = result.message
    if (result.resetToken) token.value = result.resetToken
  } catch (error) {
    errorMessage.value =
      error instanceof Error && error.message === 'captcha'
        ? 'A resposta do captcha expirou ou está incorreta.'
        : 'Não foi possível processar a recuperação agora.'
    await refreshCaptcha()
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <AuthPageLayout
    eyebrow="Recuperação"
    title="Volte a acessar seu caminho."
    description="Informe seu email para receber as instruções de recuperação da conta."
  >
    <v-form class="reset-form" @submit.prevent="submit">
      <v-text-field
        v-if="!token"
        v-model="email"
        label="Seu email"
        aria-label="Seu email"
        type="email"
        autocomplete="email"
        required
      />
      <v-text-field
        v-if="token"
        v-model="password"
        label="Nova senha"
        aria-label="Nova senha"
        type="password"
        autocomplete="new-password"
        required
      />
      <v-text-field
        v-if="token"
        v-model="passwordConfirmation"
        label="Confirme a nova senha"
        aria-label="Confirme a nova senha"
        type="password"
        autocomplete="new-password"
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
      <v-alert v-if="message" type="success" variant="tonal" role="status">{{ message }}</v-alert>
      <v-alert v-if="errorMessage" type="error" variant="tonal" role="alert">
        {{ errorMessage }}
      </v-alert>
      <v-btn color="primary" type="submit" :loading="isSubmitting">
        {{ token ? 'Atualizar senha' : 'Enviar instruções' }}
      </v-btn>
    </v-form>
    <template #actions>
      <v-btn variant="text" to="/login">Voltar para entrar</v-btn>
    </template>
  </AuthPageLayout>
</template>

<style scoped>
.reset-form {
  display: grid;
  gap: 1rem;
  margin-top: 2rem;
  max-width: 34rem;
}
</style>
