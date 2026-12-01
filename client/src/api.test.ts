import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './api'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('API network failures', () => {
  it('explains how to recover when the API cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

    await expect(api.register({
      name: 'Test User',
      email: 'test@example.test',
      password: 'password123',
      nativeLanguage: 'Bengali',
      targetLanguage: 'English',
      level: 'A2'
    })).rejects.toThrow(/Cannot reach the API/)
  })
})

describe('saved learning data', () => {
  it('updates profile preferences through the profile endpoint', async () => {
    const user = { id: 'user-id', name: 'Test User', email: 'test@example.test', nativeLanguage: 'Bengali', targetLanguage: 'Bangla', level: 'B1' }
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: { user } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(api.updateProfile({ targetLanguage: 'Bangla', level: 'B1' })).resolves.toEqual({ user })
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/auth\/me$/), expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({ targetLanguage: 'Bangla', level: 'B1' })
    }))
  })

  it('deletes a saved conversation through its session endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: { success: true } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(api.deleteSession('session-id')).resolves.toEqual({ success: true })
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/chat\/sessions\/session-id$/), expect.objectContaining({
      method: 'DELETE'
    }))
  })
})

describe('multilingual local speech', () => {
  it('requests models compatible with the selected language', async () => {
    const voices = [{ id: 'Vivian', name: 'Vivian · female', language: 'French', gender: 'female' as const }]
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: { voices } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(api.speechVoices('French')).resolves.toEqual({ voices })
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/tts\/voices\?language=French$/), expect.any(Object))
  })

  it('synthesizes through the authenticated API with the chosen voice model', async () => {
    const wav = new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 65, 86, 69])
    const fetchMock = vi.fn().mockResolvedValue(new Response(wav, { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(api.synthesizeSpeech('Bonjour.', 'French', 'Vivian')).resolves.toBeInstanceOf(Blob)
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/tts\/synthesize$/), expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ text: 'Bonjour.', language: 'French', voiceId: 'Vivian' })
    }))
  })
})
