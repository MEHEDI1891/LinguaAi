const speechOutputLanguages = new Set(['English', 'Spanish', 'French', 'German'])

export function getSpeechLanguage(text: string, selectedLanguage: string): string {
  if (/[\u0980-\u09ff]/u.test(text)) return 'Bangla'
  if (/[\u3040-\u30ff\u4e00-\u9fff]/u.test(text)) return 'Japanese'
  if (/\b(?:hello|hi|hey|i|you|we|the|is|are|am|was|were|what|where|when|who|how|do|does|did|can|could|would|should|please|thanks|thank|good|like|want|need|have|has|had|this|that|my|your|today|yesterday|because|and|but|with|for|to|in|on)\b/i.test(text)) {
    return 'English'
  }
  return selectedLanguage
}

export function supportsSpeechOutput(language: string): boolean {
  return speechOutputLanguages.has(language)
}
