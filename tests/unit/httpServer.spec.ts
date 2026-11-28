// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, mkdir, writeFile, rm, open } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { get } from 'node:http'
import type { Server } from 'node:http'
import { createHttpServer } from '../../server/http'
import type { GenerationRequest, GenerationResponse } from '../../server/index'
import { readServerEnvironment } from '../../server/start'

const origin = 'https://lamarr.example'
const servers: Server[] = []
const directories: string[] = []
async function listen(options: Parameters<typeof createHttpServer>[0] = {}) {
  const server = createHttpServer({ origin, ...options })
  servers.push(server)
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('No test listener')
  return `http://127.0.0.1:${address.port}`
}
function post(body = '{}', headers: Record<string, string> = {}) {
  return {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', ...headers },
    body,
  }
}
afterEach(async () => {
  vi.unstubAllEnvs()
  for (const server of servers.splice(0)) {
    if (!server.listening) continue
    server.closeAllConnections()
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    )
  }
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true })
})

describe('Node HTTP API', () => {
  it('dispatches JSON from the allowed origin and ignores spoofed forwarding headers by default', async () => {
    const handler = vi.fn(async (request: GenerationRequest, response: GenerationResponse) => {
      response.json({ body: request.body, ip: request.ip })
    })
    const url = await listen({ generationHandler: handler })
    const response = await fetch(
      `${url}/api/generate-trail`,
      post('{"requestId":"example"}', { 'X-Forwarded-For': '203.0.113.50' }),
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ body: { requestId: 'example' }, ip: '127.0.0.1' })
    expect(handler).toHaveBeenCalledTimes(1)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  it('only uses forwarding information when a trusted proxy hop count is explicitly configured', async () => {
    const url = await listen({
      trustProxyHops: 1,
      generationHandler: async (request: GenerationRequest, response: GenerationResponse) => {
        response.json({ ip: request.ip })
      },
    })
    const response = await fetch(
      `${url}/api/generate-trail`,
      post('{}', { 'X-Forwarded-For': '198.51.100.99, 203.0.113.20' }),
    )
    expect(await response.json()).toEqual({ ip: '203.0.113.20' })
  })

  it.each([
    { headers: { Origin: 'https://foreign.example' }, expected: 403 },
    { headers: { Origin: '' }, expected: 403 },
    { headers: { 'Sec-Fetch-Site': 'cross-site' }, expected: 403 },
    { headers: { 'Content-Type': 'text/plain' }, expected: 415 },
  ])('rejects an invalid caller before dispatch: $expected', async ({ headers, expected }) => {
    const handler = vi.fn()
    const url = await listen({ generationHandler: handler })
    expect((await fetch(`${url}/api/generate-trail`, post('{}', headers))).status).toBe(expected)
    expect(handler).not.toHaveBeenCalled()
  })

  it('rejects malformed and oversized JSON before dispatch', async () => {
    const handler = vi.fn()
    const url = await listen({ generationHandler: handler })
    expect((await fetch(`${url}/api/generate-trail`, post('{bad'))).status).toBe(400)
    expect(
      (await fetch(`${url}/api/generate-trail`, post(JSON.stringify({ value: 'a'.repeat(33000) }))))
        .status,
    ).toBe(413)
    expect(handler).not.toHaveBeenCalled()
  })

  it('bounds the full request and aborts the generation signal without double writing', async () => {
    let signal: AbortSignal | undefined
    const url = await listen({
      requestTimeoutMs: 100,
      generationHandler: async (request: GenerationRequest, response: GenerationResponse) => {
        signal = request.signal
        await new Promise<void>((resolve) =>
          request.signal?.addEventListener('abort', () => resolve(), { once: true }),
        )
        response.json({ ignored: true })
      },
    })
    const response = await fetch(`${url}/api/generate-trail`, post())
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: 'timeout' })
    expect(signal?.aborted).toBe(true)
  })

  it('aborts a timed-out static stream without sending new headers or crashing the API', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'lamarr-stream-'))
    directories.push(directory)
    const file = await open(join(directory, 'large.bin'), 'w')
    await file.truncate(64 * 1024 * 1024)
    await file.close()
    const url = await listen({
      staticDirectory: directory,
      requestTimeoutMs: 250,
      checkDatabase: async () => ({}),
    })
    await new Promise<void>((resolve, reject) => {
      const request = get(`${url}/large.bin`, (response) => {
        expect(response.statusCode).toBe(200)
        response.pause()
        const resume = setTimeout(() => response.resume(), 500)
        response.once('aborted', () => {
          clearTimeout(resume)
          resolve()
        })
        response.once('end', () => {
          clearTimeout(resume)
          reject(new Error('Expected the slow stream to be aborted'))
        })
        response.once('error', (error) => {
          if ((error as NodeJS.ErrnoException).code !== 'ECONNRESET') reject(error)
        })
      })
      request.once('error', reject)
    })
    expect((await fetch(`${url}/api/health`)).status).toBe(200)
  })

  it('reports database readiness without invoking the AI generation handler or leaking database errors', async () => {
    const handler = vi.fn()
    const checkDatabase = vi
      .fn()
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error('postgres://private-secret'))
    const url = await listen({ checkDatabase, generationHandler: handler })
    expect((await fetch(`${url}/api/health`)).status).toBe(200)
    const failed = await fetch(`${url}/api/health`)
    expect(failed.status).toBe(503)
    expect(await failed.text()).toBe('{"status":"unavailable"}')
    expect(handler).not.toHaveBeenCalled()
  })

  it('serves the frontend and SPA routes while API and missing asset paths remain 404', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'lamarr-http-'))
    directories.push(directory)
    const dist = join(directory, 'dist')
    await mkdir(join(dist, 'assets'), { recursive: true })
    await writeFile(join(dist, 'index.html'), '<h1>Lamarr</h1>')
    await writeFile(join(dist, 'assets/app.js'), 'console.log("app")')
    await writeFile(join(directory, 'secret.txt'), 'DO NOT SERVE')
    const url = await listen({ staticDirectory: dist })
    const navigation = { headers: { Accept: 'text/html' } }
    expect(await (await fetch(`${url}/`)).text()).toBe('<h1>Lamarr</h1>')
    expect(await (await fetch(`${url}/trilhas/nova`, navigation)).text()).toBe('<h1>Lamarr</h1>')
    const asset = await fetch(`${url}/assets/app.js`)
    expect(asset.headers.get('content-type')).toContain('javascript')
    expect((await fetch(`${url}/assets/missing.js`, navigation)).status).toBe(404)
    expect((await fetch(`${url}/api/missing`, navigation)).status).toBe(404)
    const escape = await fetch(`${url}/%2e%2e%2fsecret.txt`)
    expect(escape.status).toBe(404)
    expect(await escape.text()).not.toContain('DO NOT SERVE')
  })
})

describe('API startup environment', () => {
  beforeEach(() => {
    vi.stubEnv('DATABASE_URL', 'postgres://user:password@localhost/database')
    vi.stubEnv('OPENAI_API_KEY', 'server-key')
    vi.stubEnv('APP_ORIGIN', origin)
    vi.stubEnv('NODE_ENV', 'production')
  })
  it('requires the production origin and rejects paths or credentials', () => {
    vi.stubEnv('APP_ORIGIN', '')
    expect(readServerEnvironment).toThrow('APP_ORIGIN')
    vi.stubEnv('APP_ORIGIN', 'https://example.com/path')
    expect(readServerEnvironment).toThrow('APP_ORIGIN')
    vi.stubEnv('APP_ORIGIN', 'https://user:password@example.com')
    expect(readServerEnvironment).toThrow('APP_ORIGIN')
  })
  it('rejects missing private settings and unsafe port or proxy settings', () => {
    vi.stubEnv('DATABASE_URL', '')
    expect(readServerEnvironment).toThrow('DATABASE_URL')
    vi.stubEnv('DATABASE_URL', 'postgres://localhost/database')
    vi.stubEnv('OPENAI_API_KEY', '')
    expect(readServerEnvironment).toThrow('OPENAI_API_KEY')
    vi.stubEnv('OPENAI_API_KEY', 'key')
    vi.stubEnv('PORT', '0')
    expect(readServerEnvironment).toThrow('PORT')
    vi.stubEnv('PORT', '3001')
    vi.stubEnv('TRUST_PROXY_HOPS', '-1')
    expect(readServerEnvironment).toThrow('TRUST_PROXY_HOPS')
  })
})
