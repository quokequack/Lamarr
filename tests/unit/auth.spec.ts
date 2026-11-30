// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createCaptcha, verifyCaptcha } from '../../server/captcha'
import { hashPassword, verifyPassword } from '../../server/authRepository'

describe('account security boundaries', () => {
  it('accepts a captcha answer once and rejects reuse', () => {
    const challenge = createCaptcha()
    const answer = challenge.prompt.match(/(\d+) [+-] (\d+)/)
    if (!answer) throw new Error('Unexpected captcha prompt')

    const expected = String(
      challenge.prompt.includes('+')
        ? Number(answer[1]) + Number(answer[2])
        : Number(answer[1]) - Number(answer[2]),
    )
    expect(verifyCaptcha(challenge.token, expected)).toBe(true)
    expect(verifyCaptcha(challenge.token, expected)).toBe(false)
  })

  it('stores only a salted password hash that verifies without the original password', async () => {
    const stored = await hashPassword('uma-senha-segura')

    expect(stored).not.toContain('uma-senha-segura')
    expect(await verifyPassword('uma-senha-segura', stored)).toBe(true)
    expect(await verifyPassword('outra-senha', stored)).toBe(false)
  })
})
