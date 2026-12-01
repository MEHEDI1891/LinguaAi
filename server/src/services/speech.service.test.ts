import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../env.js', () => ({
  env: {
    TTS_BASE_URL: 'http://speech:5000'
  }
}))

import { listSpeechVoices, SpeechServiceError, synthesizeSpeech } from './speech.service.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('local multilingual speech service', () => {
  it('loads voice models for the selected language', async () => {
    const fetchMock = vi.fn(async () => Response.json({
      voices: [{ id: 'Ryan', name: 'Ryan · male', language: 'French', gender: 'male' }]
    }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(listSpeechVoices('French')).resolves.toEqual([
      { id: 'Ryan', name: 'Ryan · male', language: 'French', gender: 'male' }
    ])
    expect(fetchMock).toHaveBeenCalledWith(
      'http://speech:5000/voices?language=French',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    )
  })

  it('synthesizes with the selected language and model', async () => {
    let requestBody: Record<string, unknown> | undefined
    const wav = new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 65, 86, 69])
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      requestBody = JSON.parse(String(init?.body))
      return new Response(wav)
    }))

    await expect(synthesizeSpeech('Bonjour.', 'French', 'Ryan')).resolves.toEqual(wav)
    expect(requestBody).toEqual({
      text: 'Bonjour.',
      language: 'French',
      voiceId: 'Ryan'
    })
  })

  it('reports an offline local voice service explicitly', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('connection refused')))

    await expect(listSpeechVoices('English'))
      .rejects.toMatchObject({ code: 'unavailable' } satisfies Partial<SpeechServiceError>)
  })

  it('rejects malformed voice lists and non-audio synthesis responses', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/voices')) return Response.json({ voices: [{ id: 'invalid' }] })
      return Response.json({ error: 'invalid request' })
    }))

    await expect(listSpeechVoices('English'))
      .rejects.toMatchObject({ code: 'upstream_error' } satisfies Partial<SpeechServiceError>)
    await expect(synthesizeSpeech('Hello.', 'English', 'Ryan'))
      .rejects.toMatchObject({ code: 'upstream_error' } satisfies Partial<SpeechServiceError>)
  })

  it('accepts an empty voice list for languages with no local speech output', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ voices: [] })))

    await expect(listSpeechVoices('Bangla')).resolves.toEqual([])
  })
})
