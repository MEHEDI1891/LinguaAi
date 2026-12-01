import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../env.js', () => ({
  env: {
    OLLAMA_BASE_URL: 'http://ollama:11434',
  OLLAMA_MODEL: 'llama3.2:3b',
    OLLAMA_TIMEOUT_MS: 1000
  }
}))

import { AiServiceError, checkAiHealth, formatTutorResponse, generateTutorResponse } from './ai.service.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

const validTutorResponse = {
  reply: 'I went to the market yesterday.',
  correction: 'I went to the market yesterday.',
  explanation: 'Use the past-tense verb for a completed action.',
  suggestion: 'Yesterday, I visited the market.',
  nextQuestion: 'What did you buy there?'
}

const bengaliTutorResponse = {
  reply: 'আমি ভালো আছি, ধন্যবাদ!',
  correction: '',
  explanation: '',
  suggestion: '',
  nextQuestion: 'আপনি কেমন আছেন?'
}

describe('Ollama tutor service', () => {
  it('formats tutor feedback labels in the learner’s native language', () => {
    const formatted = formatTutorResponse({
      reply: 'ভালো বলেছেন।',
      correction: 'আমি ভালো আছি।',
      explanation: 'এখানে ক্রিয়ার সঠিক রূপটি ব্যবহার করা হয়েছে।',
      suggestion: 'আমি বেশ ভালো আছি।',
      nextQuestion: 'আপনার দিনটি কেমন কাটল?'
    }, 'Bengali')

    expect(formatted).toContain('সংশোধন:')
    expect(formatted).toContain('ব্যাখ্যা:')
    expect(formatted).toContain('আরও স্বাভাবিকভাবে:')
    expect(formatted).not.toContain('Correction:')
  })

  it('sends server instructions and persisted chat history to the selected model', async () => {
    let requestBody: Record<string, unknown> | undefined
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      requestBody = JSON.parse(String(init.body))
      return Response.json({ message: { content: JSON.stringify(validTutorResponse) } })
    }))

    const result = await generateTutorResponse({
      targetLanguage: 'English',
      nativeLanguage: 'Bengali',
      level: 'A2',
      topic: 'Daily life',
      history: [{ role: 'user', content: 'I like this market.' }],
      message: 'I go to the market yesterday.'
    })

    const messages = requestBody?.messages as Array<{ role: string; content: string }>
    expect(requestBody).toMatchObject({ model: 'llama3.2:3b', stream: false })
    expect(requestBody?.format).toMatchObject({
      type: 'object',
      required: ['reply', 'correction', 'explanation', 'suggestion', 'nextQuestion'],
      additionalProperties: false
    })
    expect(messages[0].role).toBe('system')
    expect(messages[0].content).toContain('"English"')
    expect(messages[0].content).toContain('language of the latest learner message')
    expect(messages[0].content).toContain('Clear English input must receive an English reply')
    expect(messages[1]).toEqual({ role: 'user', content: 'I like this market.' })
    expect(messages[2]).toEqual({ role: 'user', content: 'I go to the market yesterday.' })
    expect(result).toEqual(validTutorResponse)
  })

  it('instructs the model to reply in Bengali to Banglish and English to English', async () => {
    let requestBody: Record<string, unknown> | undefined
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      requestBody = JSON.parse(String(init.body))
      return Response.json({ message: { content: JSON.stringify(bengaliTutorResponse) } })
    }))

    await generateTutorResponse({
      targetLanguage: 'English',
      nativeLanguage: 'Bengali',
      level: 'A2',
      topic: 'Daily life',
      history: [],
      message: 'ami bhalo achi, tumi kemon acho?'
    })

    const messages = requestBody?.messages as Array<{ role: string; content: string }>
    expect(messages[0].content).toContain('Latin-letter text like "ami bhalo achi" is Banglish')
    expect(messages[0].content).toContain('"Bengali"')
    expect(messages[0].content).toContain('If it is English, reply in English')
    expect(messages[0].content).toContain('must receive a Bengali-script reply')
    expect(messages[1].content).toBe('ami bhalo achi, tumi kemon acho?')
  })

  it('retries in English when conversation history pulls the model into Bengali', async () => {
    const requestBodies: Array<{ messages: Array<{ role: string; content: string }> }> = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as typeof requestBodies[number]
      requestBodies.push(body)
      const response = requestBodies.length === 1 ? bengaliTutorResponse : validTutorResponse
      return Response.json({ message: { content: JSON.stringify(response) } })
    }))

    const result = await generateTutorResponse({
      targetLanguage: 'English',
      nativeLanguage: 'Bengali',
      level: 'A2',
      topic: 'Daily life',
      history: [
        { role: 'user', content: 'ami bhalo achi' },
        { role: 'assistant', content: bengaliTutorResponse.reply }
      ],
      message: 'What did you do today?'
    })

    expect(result).toEqual(validTutorResponse)
    expect(requestBodies).toHaveLength(2)
    expect(requestBodies[1].messages[0].content).toContain('STRICT RETRY: Respond only in English')
  })

  it('falls back in English if the model ignores both language instructions', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      message: { content: JSON.stringify(bengaliTutorResponse) }
    })))
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    const result = await generateTutorResponse({
      targetLanguage: 'English',
      nativeLanguage: 'Bengali',
      level: 'A2',
      topic: 'Daily life',
      history: [{ role: 'assistant', content: bengaliTutorResponse.reply }],
      message: 'What did you do today?'
    })

    expect(result.reply).toContain('keep practicing')
    expect(result.reply).not.toMatch(/[\u0980-\u09ff]/u)
  })

  it('uses English fallback for English input from a Bengali-profile learner', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      message: { content: 'not valid json' }
    })))
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    const result = await generateTutorResponse({
      targetLanguage: 'English',
      nativeLanguage: 'Bengali',
      level: 'A2',
      topic: 'Daily life',
      history: [],
      message: 'Hello'
    })

    expect(result.reply).toContain('keep practicing')
    expect(result.nextQuestion).toContain('What else')
  })

  it('uses Bengali fallback for Banglish input when Ollama returns malformed JSON', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      message: { content: 'not valid json' }
    })))
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    const result = await generateTutorResponse({
      targetLanguage: 'English',
      nativeLanguage: 'Bengali',
      level: 'A2',
      topic: 'Daily life',
      history: [],
      message: 'ami bhalo achi'
    })

    expect(result.reply).toContain('অনুশীলন')
    expect(result.nextQuestion).toContain('বলতে')
  })

  it('formats feedback labels to match English replies from Bengali-profile learners', () => {
    const formatted = formatTutorResponse({
      reply: 'That sounds lovely.',
      correction: 'I went yesterday.',
      explanation: 'Use the past tense.',
      suggestion: '',
      nextQuestion: 'Where did you go?'
    }, 'Bengali')

    expect(formatted).toContain('Correction:')
    expect(formatted).not.toContain('সংশোধন:')
  })

  it('reports an unavailable Ollama service without leaking request content', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('connection refused')))

    await expect(generateTutorResponse({
      targetLanguage: 'English',
      nativeLanguage: 'Bengali',
      level: 'A2',
      topic: 'Daily life',
      history: [],
      message: 'private practice message'
    })).rejects.toMatchObject({ code: 'unavailable' } satisfies Partial<AiServiceError>)
  })

  it('classifies aborted requests as timeouts', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('Timed out', 'AbortError')))

    await expect(generateTutorResponse({
      targetLanguage: 'English',
      nativeLanguage: 'Bengali',
      level: 'A2',
      topic: 'Daily life',
      history: [],
      message: 'Hello'
    })).rejects.toMatchObject({ code: 'timeout' } satisfies Partial<AiServiceError>)
  })

  it('identifies a model that is not installed', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('model not found', { status: 404 })))

    await expect(generateTutorResponse({
      targetLanguage: 'English',
      nativeLanguage: 'Bengali',
      level: 'A2',
      topic: 'Daily life',
      history: [],
      message: 'Hello'
    })).rejects.toMatchObject({ code: 'model_missing' } satisfies Partial<AiServiceError>)
  })

  it('answers identity questions from the backend without calling Ollama', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const result = await generateTutorResponse({
      targetLanguage: 'English', nativeLanguage: 'Bengali', level: 'A2',
      topic: 'Daily life', history: [], message: 'Who created you?'
    })
    expect(result.reply).toContain('built by Mehedi Al Mohan and team')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reports model readiness from Ollama tags', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ models: [{ name: 'llama3.2:3b' }] })))

    await expect(checkAiHealth()).resolves.toEqual({ status: 'ready', model: 'llama3.2:3b' })
  })
})
