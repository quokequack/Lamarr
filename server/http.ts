import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { isIP } from 'node:net'
import { createReadStream } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { generateTrail } from './index.js'
import type { GenerationRequest, GenerationResponse } from './index.js'
import { getPostgresDatabase } from './database.js'
import { handleAuthRequest } from './auth.js'
import type { AuthRequest, AuthResponse } from './auth.js'
import type { Pool } from 'pg'

interface HttpServerOptions {
  origin?: string
  generationHandler?: (request: GenerationRequest, response: GenerationResponse) => Promise<void>
  checkDatabase?: () => Promise<unknown>
  staticDirectory?: string
  requestTimeoutMs?: number
  trustProxyHops?: number
  authDatabase?: Pool
}

class HttpRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code)
  }
}

function sendJson(
  response: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  if (response.writableEnded || response.destroyed) return
  if (response.headersSent) {
    response.destroy()
    return
  }
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  })
  response.end(status === 204 ? undefined : JSON.stringify(body))
}

function getHeader(request: IncomingMessage, name: string): string | undefined {
  const value = request.headers[name.toLowerCase()]
  if (Array.isArray(value)) return value.join(', ')
  return value
}

function getCookies(request: IncomingMessage): Record<string, string> {
  const header = getHeader(request, 'Cookie')
  if (!header) return {}
  const cookies: Record<string, string> = {}
  for (const part of header.split(';')) {
    const [name, value] = part.trim().split('=')
    if (!name || !value) continue
    try {
      cookies[name] = decodeURIComponent(value)
    } catch {
      cookies[name] = ''
    }
  }
  return cookies
}

function getClientAddress(request: IncomingMessage, trustedHops: number): string {
  const remoteAddress = request.socket.remoteAddress ?? 'unknown'
  if (!trustedHops) return remoteAddress.replace(/^::ffff:/, '')
  const forwarded =
    getHeader(request, 'X-Forwarded-For')
      ?.split(',')
      .map((value) => value.trim()) ?? []
  if (!forwarded.every((value) => isIP(value))) return remoteAddress.replace(/^::ffff:/, '')
  const addresses = [...forwarded, remoteAddress]
  const index = Math.max(0, addresses.length - 1 - trustedHops)
  return addresses[index].replace(/^::ffff:/, '')
}

function assertGenerationRequest(request: IncomingMessage, origin?: string): void {
  const requestOrigin = getHeader(request, 'Origin')
  const hasInvalidOrigin = Boolean(origin) && requestOrigin !== origin
  const isCrossSite = getHeader(request, 'Sec-Fetch-Site') === 'cross-site'
  if (hasInvalidOrigin || isCrossSite) throw new HttpRequestError(403, 'origin')
  const contentType = getHeader(request, 'Content-Type')?.split(';')[0].trim().toLowerCase()
  if (contentType !== 'application/json') throw new HttpRequestError(415, 'content-type')
  if (Number(getHeader(request, 'Content-Length') ?? 0) > 32000)
    throw new HttpRequestError(413, 'size')
}

function assertSameOrigin(request: IncomingMessage, origin?: string, requireOrigin = false): void {
  const requestOrigin = getHeader(request, 'Origin')
  const hasInvalidOrigin =
    Boolean(origin) &&
    (requireOrigin ? requestOrigin !== origin : requestOrigin && requestOrigin !== origin)
  const isCrossSite = getHeader(request, 'Sec-Fetch-Site') === 'cross-site'
  if (hasInvalidOrigin || isCrossSite) throw new HttpRequestError(403, 'origin')
}

function assertJsonRequest(request: IncomingMessage): void {
  const contentType = getHeader(request, 'Content-Type')?.split(';')[0].trim().toLowerCase()
  if (contentType !== 'application/json') throw new HttpRequestError(415, 'content-type')
  if (Number(getHeader(request, 'Content-Length') ?? 0) > 32000)
    throw new HttpRequestError(413, 'size')
}

function readJsonBody(request: IncomingMessage, signal: AbortSignal): Promise<unknown> {
  return new Promise((resolveBody, reject) => {
    const chunks: Buffer[] = []
    let bytes = 0
    let finished = false
    const finish = (error?: Error, body?: unknown) => {
      if (finished) return
      finished = true
      signal.removeEventListener('abort', abort)
      if (error) {
        reject(error)
        return
      }
      resolveBody(body)
    }
    const abort = () => finish(new HttpRequestError(503, 'timeout'))
    if (signal.aborted) {
      abort()
      return
    }
    signal.addEventListener('abort', abort, { once: true })
    request.on('data', (chunk: Buffer) => {
      if (finished) return
      bytes += chunk.length
      if (bytes > 32000) {
        finish(new HttpRequestError(413, 'size'))
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => {
      if (finished) return
      try {
        finish(undefined, JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        finish(new HttpRequestError(400, 'invalid-json'))
      }
    })
    request.on('error', () => finish(new HttpRequestError(400, 'request')))
    request.on('aborted', () => finish(new HttpRequestError(400, 'request')))
  })
}

async function handleGeneration(
  request: IncomingMessage,
  response: ServerResponse,
  options: HttpServerOptions,
  signal: AbortSignal,
): Promise<void> {
  if (request.method !== 'POST') {
    sendJson(response, 405, { error: 'method' })
    return
  }
  assertGenerationRequest(request, options.origin)
  const body = await readJsonBody(request, signal)
  const headers: Record<string, string | undefined> = {}
  for (const name of Object.keys(request.headers)) headers[name] = getHeader(request, name)
  let status = 200
  const adapter: GenerationResponse = {
    status(code: number) {
      status = code
      return adapter
    },
    json(value: unknown) {
      sendJson(response, status, value)
    },
  }
  const handler = options.generationHandler ?? generateTrail
  await handler(
    {
      method: request.method,
      ip: getClientAddress(request, options.trustProxyHops ?? 0),
      headers,
      get: (name) => getHeader(request, name),
      body,
      signal,
    },
    adapter,
  )
}

async function handleAccountApi(
  request: IncomingMessage,
  response: ServerResponse,
  options: HttpServerOptions,
  signal: AbortSignal,
): Promise<void> {
  assertSameOrigin(request, options.origin, request.method === 'POST')
  if (request.method === 'POST') assertJsonRequest(request)
  const body = request.method === 'POST' ? await readJsonBody(request, signal) : undefined
  const path = new URL(request.url ?? '/', 'http://localhost').pathname
  let status = 200
  const adapter: AuthResponse = {
    status(code: number) {
      status = code
      return adapter
    },
    json(value: unknown, headers = {}) {
      sendJson(response, status, value, headers)
    },
  }
  const authRequest: AuthRequest = {
    method: request.method ?? 'GET',
    path,
    query: request.url ?? path,
    body,
    cookies: getCookies(request),
  }
  await handleAuthRequest(authRequest, adapter, options.authDatabase ?? getPostgresDatabase())
}

async function serveHealth(
  request: IncomingMessage,
  response: ServerResponse,
  options: HttpServerOptions,
): Promise<void> {
  if (request.method !== 'GET') {
    sendJson(response, 405, { error: 'method' })
    return
  }
  try {
    const checkDatabase = options.checkDatabase ?? (() => getPostgresDatabase().query('SELECT 1'))
    await checkDatabase()
    sendJson(response, 200, { status: 'ready' })
  } catch {
    sendJson(response, 503, { status: 'unavailable' })
  }
}

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

async function getStaticFile(directory: string, pathname: string): Promise<string | undefined> {
  try {
    const root = await realpath(resolve(directory))
    const candidate = resolve(root, `.${pathname}`)
    if (!candidate.startsWith(root + sep)) return undefined
    const file = await realpath(candidate)
    if (!file.startsWith(root + sep)) return undefined
    if (!(await stat(file)).isFile()) return undefined
    return file
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR') return undefined
    throw error
  }
}

async function serveStatic(
  request: IncomingMessage,
  response: ServerResponse,
  options: HttpServerOptions,
  pathname: string,
): Promise<void> {
  const canRead = request.method === 'GET' || request.method === 'HEAD'
  if (!canRead) {
    sendJson(response, 405, { error: 'method' })
    return
  }
  const directory = options.staticDirectory ?? resolve('dist')
  let file = await getStaticFile(directory, pathname === '/' ? '/index.html' : pathname)
  const isNavigation = !extname(pathname) && getHeader(request, 'Accept')?.includes('text/html')
  if (!file && isNavigation) file = await getStaticFile(directory, '/index.html')
  if (!file) {
    sendJson(response, 404, { error: 'not-found' })
    return
  }
  const details = await stat(file)
  response.writeHead(200, {
    'Content-Type': contentTypes[extname(file)] ?? 'application/octet-stream',
    'Content-Length': details.size,
    'Cache-Control': 'no-cache',
  })
  if (request.method === 'HEAD') {
    response.end()
    return
  }
  await pipeline(createReadStream(file), response)
}

async function routeRequest(
  request: IncomingMessage,
  response: ServerResponse,
  options: HttpServerOptions,
  signal: AbortSignal,
): Promise<void> {
  let pathname: string
  try {
    pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)
  } catch {
    throw new HttpRequestError(400, 'path')
  }
  if (pathname === '/api/generate-trail') {
    await handleGeneration(request, response, options, signal)
    return
  }
  if (
    pathname.startsWith('/api/auth/') ||
    pathname === '/api/trails' ||
    pathname.startsWith('/api/trails/')
  ) {
    await handleAccountApi(request, response, options, signal)
    return
  }
  if (pathname === '/api/health') {
    await serveHealth(request, response, options)
    return
  }
  if (pathname.startsWith('/api/') || pathname === '/api') {
    sendJson(response, 404, { error: 'not-found' })
    return
  }
  await serveStatic(request, response, options, pathname)
}

export function createHttpServer(options: HttpServerOptions = {}) {
  return createServer(
    {
      requestTimeout: options.requestTimeoutMs ?? 55000,
      headersTimeout: Math.min(10000, options.requestTimeoutMs ?? 55000),
    },
    (request, response) => {
      response.setHeader('X-Content-Type-Options', 'nosniff')
      response.setHeader('X-Frame-Options', 'DENY')
      const controller = new AbortController()
      const timeout = setTimeout(() => {
        controller.abort()
        sendJson(response, 503, { error: 'timeout' })
      }, options.requestTimeoutMs ?? 55000)
      response.once('close', () => {
        clearTimeout(timeout)
        controller.abort()
      })
      void routeRequest(request, response, options, controller.signal).catch((error) => {
        if (error instanceof HttpRequestError) {
          sendJson(response, error.status, { error: error.code })
          return
        }
        console.error('http-request-failed', {
          name: error instanceof Error ? error.name : 'unknown',
        })
        if (response.headersSent) {
          response.destroy()
          return
        }
        sendJson(response, 500, { error: 'internal' })
      })
    },
  )
}
