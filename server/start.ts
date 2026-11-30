import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHttpServer } from './http.js'
import { closePostgresDatabase } from './database.js'

function readInteger(
  value: string | undefined,
  fallback: number,
  maximum: number,
  name: string,
): number {
  if (value === undefined) return fallback
  const parsed = Number(value)
  const isValid = Number.isInteger(parsed) && parsed >= 0 && parsed <= maximum
  if (!isValid) throw new Error(`${name} inválido.`)
  return parsed
}

function readOrigin(value?: string): string | undefined {
  if (!value) {
    if (process.env.NODE_ENV === 'production')
      throw new Error('APP_ORIGIN é obrigatório em produção.')
    return undefined
  }
  const parsed = new URL(value)
  const isHttp = parsed.protocol === 'http:' || parsed.protocol === 'https:'
  const hasExtraParts =
    parsed.pathname !== '/' || parsed.search || parsed.hash || parsed.username || parsed.password
  if (!isHttp || hasExtraParts)
    throw new Error(
      'APP_ORIGIN deve conter somente a origem HTTP/HTTPS, sem caminho ou credenciais.',
    )
  return parsed.origin
}

function readPasswordResetDeliveryUrl(value?: string): string | undefined {
  if (!value) {
    if (process.env.NODE_ENV === 'production')
      throw new Error('PASSWORD_RESET_DELIVERY_URL é obrigatório em produção.')
    return undefined
  }
  const parsed = new URL(value)
  const isHttpsInProduction = process.env.NODE_ENV !== 'production' || parsed.protocol === 'https:'
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !isHttpsInProduction)
    throw new Error('PASSWORD_RESET_DELIVERY_URL deve ser uma URL HTTP/HTTPS segura.')
  return parsed.toString()
}

export function readServerEnvironment() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL é obrigatório no servidor.')
  if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY é obrigatório no servidor.')
  const origin = readOrigin(process.env.APP_ORIGIN)
  const port = readInteger(process.env.PORT, 3001, 65535, 'PORT')
  if (!port) throw new Error('PORT deve ser maior que zero.')
  const globalDailyGenerationLimit = readInteger(
    process.env.GLOBAL_DAILY_GENERATION_LIMIT,
    100,
    100000,
    'GLOBAL_DAILY_GENERATION_LIMIT',
  )
  if (!globalDailyGenerationLimit)
    throw new Error('GLOBAL_DAILY_GENERATION_LIMIT deve ser maior que zero.')
  const trustProxyHops = readInteger(process.env.TRUST_PROXY_HOPS, 0, 10, 'TRUST_PROXY_HOPS')
  const passwordResetDeliveryUrl = readPasswordResetDeliveryUrl(
    process.env.PASSWORD_RESET_DELIVERY_URL,
  )
  if (process.env.NODE_ENV === 'production' && !process.env.AUTH_SECRET)
    throw new Error('AUTH_SECRET é obrigatório em produção.')
  return {
    globalDailyGenerationLimit,
    origin,
    port,
    host: process.env.HOST ?? '0.0.0.0',
    trustProxyHops,
    passwordResetDeliveryUrl,
  }
}

export async function startApi(): Promise<void> {
  const configuration = readServerEnvironment()
  const server = createHttpServer({
    origin: configuration.origin,
    trustProxyHops: configuration.trustProxyHops,
  })
  await new Promise<void>((ready, reject) => {
    server.once('error', reject)
    server.listen(configuration.port, configuration.host, ready)
  })
  console.info('api-listening', { port: configuration.port, origin: configuration.origin })
  let stopping = false
  const stop = async () => {
    if (stopping) return
    stopping = true
    const deadline = setTimeout(() => server.closeAllConnections(), 10000)
    deadline.unref()
    await new Promise<void>((done) => server.close(() => done()))
    clearTimeout(deadline)
    await closePostgresDatabase()
  }
  process.once('SIGTERM', () => {
    void stop().catch(() => {
      process.exitCode = 1
    })
  })
  process.once('SIGINT', () => {
    void stop().catch(() => {
      process.exitCode = 1
    })
  })
}

const isEntrypoint = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isEntrypoint) {
  void startApi().catch((error) => {
    console.error('api-start-failed', {
      reason: error instanceof Error ? error.message : 'unknown',
    })
    process.exitCode = 1
  })
}
