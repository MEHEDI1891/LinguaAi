import type { IncomingMessage, ServerResponse } from 'node:http'

export const config = { api: { bodyParser: false } }

const PREFIX = '/api/proxy'
const FORWARDED_HEADERS = [
  'accept',
  'content-type',
  'authorization',
  'cookie',
  'origin',
  'user-agent',
  'x-forwarded-for',
  'x-request-id'
]

async function readRequestBody(request: IncomingMessage): Promise<Buffer | undefined> {
  if (request.method === 'GET' || request.method === 'HEAD') return undefined
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > 26 * 1024 * 1024) throw new Error('Request body exceeds proxy limit')
    chunks.push(buffer)
  }
  return Buffer.concat(chunks)
}

function getBackendPath(request: IncomingMessage): string | undefined {
  const incoming = new URL(request.url || '/', 'https://vercel.invalid')
  const pathQuery = incoming.searchParams.get('path')
  if (pathQuery !== null) return pathQuery.replace(/^\/+/, '')
  if (incoming.pathname.startsWith(PREFIX + '/')) return incoming.pathname.slice(PREFIX.length + 1)
  return undefined
}

export default async function handler(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const backendOrigin = process.env.LINGUAAI_BACKEND_URL?.trim().replace(/\/+$/, '')
  if (!backendOrigin) {
    response.statusCode = 503
    response.setHeader('Content-Type', 'application/json; charset=utf-8')
    response.end(JSON.stringify({ error: 'LinguaAI backend is not configured. Set LINGUAAI_BACKEND_URL in Vercel.' }))
    return
  }

  let backend: URL
  try {
    backend = new URL(backendOrigin)
    if (!['https:', 'http:'].includes(backend.protocol)) throw new Error('Unsupported backend protocol')
  } catch {
    response.statusCode = 500
    response.end('Invalid LINGUAAI_BACKEND_URL configuration')
    return
  }

  try {
    const backendPath = getBackendPath(request)
    if (!backendPath || backendPath.includes('..')) {
      response.statusCode = 404
      response.end('Not found')
      return
    }

    const incoming = new URL(request.url || '/', 'https://vercel.invalid')
    const query = new URLSearchParams(incoming.searchParams)
    query.delete('path')
    const upstream = new URL(`/api/v1/${backendPath}${query.toString() ? `?${query.toString()}` : ''}`, backend)
    const headers = new Headers()
    for (const name of FORWARDED_HEADERS) {
      const value = request.headers[name]
      if (typeof value === 'string') headers.set(name, value)
      else if (Array.isArray(value)) headers.set(name, value.join(', '))
    }

    const body = await readRequestBody(request)
    const upstreamResponse = await fetch(upstream, {
      method: request.method || 'GET',
      headers,
      body,
      signal: AbortSignal.timeout(55_000),
      redirect: 'manual'
    })

    response.statusCode = upstreamResponse.status
    upstreamResponse.headers.forEach((value, name) => {
      if (!['connection', 'content-length', 'transfer-encoding', 'content-encoding', 'set-cookie'].includes(name.toLowerCase())) {
        response.setHeader(name, value)
      }
    })

    const cookies = upstreamResponse.headers.getSetCookie?.() ?? []
    const fallbackCookie = upstreamResponse.headers.get('set-cookie')
    if (cookies.length) response.setHeader('Set-Cookie', cookies)
    else if (fallbackCookie) response.setHeader('Set-Cookie', fallbackCookie)

    const payload = Buffer.from(await upstreamResponse.arrayBuffer())
    response.setHeader('Content-Length', String(payload.byteLength))
    response.end(payload)
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    response.statusCode = timedOut ? 504 : 502
    response.setHeader('Content-Type', 'application/json; charset=utf-8')
    response.end(JSON.stringify({
      error: timedOut
        ? 'The LinguaAI backend took too long to respond. Try a shorter message.'
        : 'The LinguaAI backend could not be reached. Check the backend deployment and try again.'
    }))
  }
}
