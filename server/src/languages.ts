import { z } from 'zod'

export const supportedLanguages = ['English', 'Spanish', 'French', 'German', 'Japanese', 'Bangla', 'Bengali'] as const
export const speechLanguageSchema = z.enum(['English', 'Spanish', 'French', 'German', 'Japanese', 'Bangla'])
export const languageSchema = z.enum(supportedLanguages)
