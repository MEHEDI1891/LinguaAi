import { z } from 'zod'
import { env } from '../env.js'

const speechBaseUrl = env.TTS_BASE_URL.replace(/\/+$/, '')
const requestTimeoutMs = 300000
const speechVoicesSchema = z.object({
  voices: z.array(z.object({
    id: z.string().min(1),
    language: z.string().min(1),
    name: z.string().min(1),
    gender: z.enum(['male', 'female'])
  }))
})

export type SpeechVoice = z.infer<typeof speechVoicesSchema>['voices'][number]
export type SpeechFailureCode = 'unavailable' | 'timeout' | 'upstream_error'

export class SpeechServiceError extends Error {
  constructor(readonly code: SpeechFailureCode, readonly diagnostic?: string) {
    super(code)
    this.name = 'SpeechServiceError'
  }
}

async function fetchSpeechService(path: string, options: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(`${speechBaseUrl}${path}`, {
      ...options,
      signal: AbortSignal.timeout(requestTimeoutMs)
    })
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new SpeechServiceError('timeout', error.name)
    }
    throw new SpeechServiceError('unavailable', error instanceof Error ? error.name : 'unknown network error')
  }
}

export async function listSpeechVoices(language: string): Promise<SpeechVoice[]> {
  const response = await fetchSpeechService(`/voices?language=${encodeURIComponent(language)}`)
  if (!response.ok) throw new SpeechServiceError('upstream_error', `HTTP ${response.status}`)
  try {
    const result = speechVoicesSchema.safeParse(await response.json())
    if (!result.success || result.data.voices.some(voice => voice.language !== language)) {
      throw new SpeechServiceError('upstream_error', 'invalid voice list')
    }
    return result.data.voices
  } catch (error) {
    if (error instanceof SpeechServiceError) throw error
    throw new SpeechServiceError('upstream_error', 'invalid voice list')
  }
}

export async function synthesizeSpeech(text: string, language: string, voiceId: string): Promise<Uint8Array> {
  const response = await fetchSpeechService('/synthesize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, language, voiceId })
  })
  if (!response.ok) throw new SpeechServiceError('upstream_error', `HTTP ${response.status}`)

  try {
    const audio = new Uint8Array(await response.arrayBuffer())
    const isWaveFile = audio.byteLength >= 12
      && String.fromCharCode(...audio.subarray(0, 4)) === 'RIFF'
      && String.fromCharCode(...audio.subarray(8, 12)) === 'WAVE'
    if (!isWaveFile) throw new SpeechServiceError('upstream_error', 'invalid WAV response')
    return audio
  } catch (error) {
    if (error instanceof SpeechServiceError) throw error
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new SpeechServiceError('timeout', error.name)
    }
    throw new SpeechServiceError('unavailable', 'audio response read failed')
  }
}

export async function recognizeSpeech(audio: Uint8Array, contentType: string, language: string): Promise<string> {
  const response = await fetchSpeechService(`/asr/recognize?language=${encodeURIComponent(language)}`, {
    method: 'POST',
    headers: { 'Content-Type': contentType },
    body: audio
  })
  let payload: unknown = {}
  try { payload = await response.json() } catch {}
  if (!response.ok) {
    const detail = payload && typeof payload === 'object' && 'detail' in payload && typeof payload.detail === 'string'
      ? payload.detail
      : 'local ASR request failed'
    throw new SpeechServiceError('upstream_error', detail)
  }
  if (!payload || typeof payload !== 'object' || !('text' in payload) || typeof payload.text !== 'string' || !payload.text.trim()) {
    throw new SpeechServiceError('upstream_error', 'invalid ASR response')
  }
  return payload.text.trim()
}
