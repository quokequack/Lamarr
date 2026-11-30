import { expect, test } from '@playwright/test'
import path from 'node:path'

test('explains registration errors before sending and accepts corrected credentials', async ({
  page,
}) => {
  await page.route('**/api/auth/captcha', (route) =>
    route.fulfill({ json: { token: 'challenge', prompt: 'Quanto é 3 + 2?' } }),
  )
  await page.route('**/api/trails*', (route) =>
    route.fulfill({ json: { trails: [], page: 1, pageCount: 0, pageSize: 10, total: 0 } }),
  )
  let submissions = 0
  let finish!: () => void
  const pendingRegistration = new Promise<void>((resolve) => (finish = resolve))
  await page.route('**/api/auth/register', async (route) => {
    submissions += 1
    expect(route.request().postDataJSON()).toMatchObject({
      password: '1234567890',
      captchaAnswer: '5',
    })
    await pendingRegistration
    await route.fulfill({
      status: 201,
      json: { user: { id: 'user-1', email: 'olive@example.com' }, savedTrail: null },
    })
  })
  await page.goto('/cadastro')
  await page.getByRole('textbox', { name: 'Seu email', exact: true }).fill('olive@example.com')
  await page.getByLabel('Senha', { exact: true }).fill('123456789')
  await page.getByLabel('Confirme sua senha', { exact: true }).fill('123456789')
  await page.getByRole('textbox', { name: 'Resposta do captcha' }).fill('5')
  await page.getByRole('button', { name: 'Criar minha conta', exact: true }).click()

  await expect(page.getByText('Use pelo menos 10 caracteres na senha.')).toBeVisible()
  await expect(
    page.getByRole('alert').filter({ hasText: 'Revise os campos destacados' }),
  ).toBeVisible()
  expect(submissions).toBe(0)
  await expect(page.getByRole('textbox', { name: 'Resposta do captcha' })).toHaveValue('5')
  const evidenceDirectory = process.env.EVIDENCE_DIR
  if (evidenceDirectory) {
    await page.screenshot({ path: path.join(evidenceDirectory, 'registration-validation.png') })
  }

  await page.getByLabel('Senha', { exact: true }).fill('1234567890')
  await page.getByLabel('Confirme sua senha', { exact: true }).fill('1234567890')
  const submit = page.getByRole('button', { name: 'Criar minha conta', exact: true })
  await submit.evaluate((button: HTMLButtonElement) => {
    button.click()
    button.click()
  })
  await expect(submit).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Novo captcha' })).toBeDisabled()
  await expect.poll(() => submissions).toBe(1)
  finish()
  await expect(page).toHaveURL(/\/trilhas$/)
})

test('blocks registration until an unavailable captcha can be loaded again', async ({ page }) => {
  let attempts = 0
  await page.route('**/api/auth/captcha', (route) => {
    attempts += 1
    if (attempts === 1) return route.fulfill({ status: 503, json: { error: 'unavailable' } })
    return route.fulfill({ json: { token: 'challenge', prompt: 'Quanto é 3 + 2?' } })
  })
  await page.goto('/cadastro')
  const submit = page.getByRole('button', { name: 'Criar minha conta', exact: true })
  await expect(submit).toBeDisabled()
  const captchaError = page
    .getByRole('alert')
    .filter({ hasText: 'Não foi possível carregar o captcha.' })
  await expect(captchaError).toBeVisible()
  await page.getByRole('button', { name: 'Novo captcha' }).click()
  await expect(submit).toBeEnabled()
  await expect(
    page.locator('label:not([aria-hidden="true"])').filter({ hasText: 'Quanto é 3 + 2?' }),
  ).toBeVisible()
  await expect(captchaError).toHaveCount(0)
})
