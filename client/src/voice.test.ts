import { describe, expect, it } from 'vitest'
import { getSpeechLanguage, supportsSpeechOutput } from './voice'

describe('local speech language selection', () => {
  it('recognizes Bengali-script replies while leaving Bengali speech output disabled', () => {
    expect(getSpeechLanguage('চলুন অনুশীলন করি।', 'English')).toBe('Bangla')
    expect(supportsSpeechOutput('Bangla')).toBe(false)
  })

  it('supports local multilingual speech for the configured Piper languages', () => {
    for (const language of ['English', 'Spanish', 'French', 'German']) {
      expect(supportsSpeechOutput(language)).toBe(true)
    }
  })

  it('uses English when the tutor replies in English, regardless of selected practice language', () => {
    expect(getSpeechLanguage('Hello, how are you today?', 'Spanish')).toBe('English')
  })

  it('detects Japanese text but does not claim local Piper speech support', () => {
    expect(getSpeechLanguage('こんにちは。', 'English')).toBe('Japanese')
    expect(supportsSpeechOutput('Japanese')).toBe(false)
  })

  it('uses the selected practice language for other supported language text', () => {
    expect(getSpeechLanguage('¡Hola! ¿Cómo estás?', 'Spanish')).toBe('Spanish')
  })
})
