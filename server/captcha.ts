import { createHmac, randomInt, randomUUID } from 'node:crypto'

interface CaptchaChallenge {
  answer: string
  expiresAt: number
}

const challenges = new Map<string, CaptchaChallenge>()
const challengeLifetimeMs = 10 * 60 * 1000

function getCaptchaSecret(): string {
  return process.env.AUTH_SECRET ?? 'lamarr-development-captcha-secret'
}

function signChallenge(id: string): string {
  return createHmac('sha256', getCaptchaSecret()).update(id).digest('hex')
}

export function createCaptcha(): { token: string; prompt: string } {
  const left = randomInt(2, 10)
  const right = randomInt(1, left)
  const subtract = randomInt(0, 2) === 1
  const answer = subtract ? left - right : left + right
  const id = randomUUID()
  challenges.set(id, { answer: String(answer), expiresAt: Date.now() + challengeLifetimeMs })
  return {
    token: `${id}.${signChallenge(id)}`,
    prompt: `Quanto é ${left} ${subtract ? '-' : '+'} ${right}?`,
  }
}

export function verifyCaptcha(token: string, answer: string): boolean {
  const [id, signature] = token.split('.')
  const challenge = id ? challenges.get(id) : undefined
  if (!challenge) return false
  if (challenge.expiresAt <= Date.now()) {
    challenges.delete(id)
    return false
  }
  const isValid = signature === signChallenge(id) && challenge.answer === answer.trim()
  if (isValid) challenges.delete(id)
  return isValid
}
