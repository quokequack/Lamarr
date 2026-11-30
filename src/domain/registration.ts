import { z } from 'zod'

export const registrationSchema = z.object({
  email: z
    .string()
    .trim()
    .email('Informe um email válido.')
    .max(320, 'Use um email com até 320 caracteres.'),
  password: z
    .string()
    .min(10, 'Use pelo menos 10 caracteres na senha.')
    .max(200, 'Use no máximo 200 caracteres na senha.'),
  passwordConfirmation: z.string().min(1, 'Confirme sua senha.'),
  captchaToken: z.string().min(1, 'Carregue um novo captcha antes de continuar.'),
  captchaAnswer: z
    .string()
    .trim()
    .min(1, 'Responda ao captcha.')
    .max(20, 'Confira a resposta do captcha.'),
})

export type RegistrationInput = z.infer<typeof registrationSchema>
export type RegistrationErrors = Partial<Record<keyof RegistrationInput, string>>

export function validateRegistration(input: RegistrationInput): RegistrationErrors {
  const errors: RegistrationErrors = {}
  const parsed = registrationSchema.safeParse(input)
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = issue.path[0] as keyof RegistrationInput
      if (!errors[field]) errors[field] = issue.message
    }
  }
  const hasMismatchedPasswords =
    input.passwordConfirmation.length > 0 && input.password !== input.passwordConfirmation
  if (hasMismatchedPasswords) errors.passwordConfirmation = 'As senhas precisam ser iguais.'
  return errors
}
