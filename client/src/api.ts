const API = (import.meta.env.VITE_API_URL || '/api/v1').replace(/\/$/, '')
export const VOICE_UI_URL = import.meta.env.VITE_VOICE_UI_URL || (import.meta.env.DEV ? 'http://localhost:5000/gradio/' : '')
let accessToken: string | null = null
export type User = { id: string; name: string; email: string; nativeLanguage: string; targetLanguage: string; level: string }
export type Message = { id: string; role: 'user'|'assistant'; content: string; inputType?: 'text'|'voice'; createdAt: string }
export type ChatSession = {id:string;language:string;topic:string;createdAt:string}
export type TutorResponse = { reply: string; correction: string; explanation: string; suggestion: string; nextQuestion: string }
export type SpeechVoice = { id: string; language: string; name: string; gender: 'male'|'female' }
export type ProgressOverview = {
  sessions: number
  totalMessages: number
  practiceMinutes: number
  dailyActivity: { day: string; messages: number }[]
}
async function rawRequest<T>(path: string, options: RequestInit = {}, retry = true): Promise<T> {
  let response: Response
  const isMultipart = typeof FormData !== 'undefined' && options.body instanceof FormData
  try {
    response = await fetch(`${API}${path}`, {
      ...options, credentials: 'include',
      headers: { ...(isMultipart ? {} : { 'Content-Type': 'application/json' }), ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}), ...(options.headers || {}) }
    })
  } catch {
    throw new Error(`Cannot reach the API at ${API}. Confirm the server is running and retry.`)
  }
  if (response.status === 401 && retry && !path.startsWith('/auth/')) {
    try {
      const refreshed = await fetch(`${API}/auth/refresh`, { method: 'POST', credentials: 'include' })
      const payload = await refreshed.json()
      if (refreshed.ok && payload.data?.accessToken) {
        accessToken = payload.data.accessToken
        return rawRequest<T>(path, options, false)
      }
    } catch {}
  }
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || 'Request failed')
  return body.data as T
}
async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  return rawRequest<T>(path, options)
}
async function rawAudioRequest(path: string, options: RequestInit, retry = true): Promise<Blob> {
  let response: Response
  try {
    response = await fetch(`${API}${path}`, {
      ...options,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...(options.headers || {})
      }
    })
  } catch {
    throw new Error(`Cannot reach the API at ${API}. Confirm the server is running and retry.`)
  }
  if (response.status === 401 && retry) {
    try {
      const refreshed = await fetch(`${API}/auth/refresh`, { method: 'POST', credentials: 'include' })
      const payload = await refreshed.json()
      if (refreshed.ok && payload.data?.accessToken) {
        accessToken = payload.data.accessToken
        return rawAudioRequest(path, options, false)
      }
    } catch {}
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(body.error || 'Could not generate tutor speech.')
  }
  return response.blob()
}
function rememberToken(result: { accessToken: string }) { accessToken = result.accessToken }
export const api = {
  register: async (payload: {name:string;email:string;password:string;nativeLanguage:string;targetLanguage:string;level:string}) => {
    const result = await request<{user:User;accessToken:string}>('/auth/register',{method:'POST',body:JSON.stringify(payload)})
    rememberToken(result); return result
  },
  login: async (email:string,password:string) => {
    const result = await request<{user:User;accessToken:string}>('/auth/login',{method:'POST',body:JSON.stringify({email,password})})
    rememberToken(result); return result
  },
  logout: async () => { try { return await request('/auth/logout',{method:'POST'}) } finally { accessToken = null } },
  me: async () => {
    if (!accessToken) {
      const refreshed = await fetch(`${API}/auth/refresh`, { method:'POST', credentials:'include' })
      const payload = await refreshed.json().catch(()=>({}))
      if (!refreshed.ok || !payload.data?.accessToken) throw new Error('Not signed in')
      accessToken = payload.data.accessToken
    }
    return request<{user:User}>('/auth/me')
  },
  updateProfile: (payload: {targetLanguage?:string;level?:string}) => request<{user:User}>('/auth/me',{method:'PATCH',body:JSON.stringify(payload)}),
  sessions: () => request<{sessions:ChatSession[]}>('/chat/sessions'),
  createSession: (language:string, topic:string) => request<{session:ChatSession}>('/chat/sessions',{method:'POST',body:JSON.stringify({language,topic})}),
  messages: (id:string) => request<{session:ChatSession;messages:Message[]}>(`/chat/sessions/${id}`),
  deleteSession: (id:string) => request<{success:boolean}>(`/chat/sessions/${id}`,{method:'DELETE'}),
  send: (id:string, content:string, inputType:'text'|'voice') => request<{message:Message;reply:Message;tutor:TutorResponse}>(`/chat/sessions/${id}/messages`,{method:'POST',body:JSON.stringify({content,inputType})}),
  speechVoices: (language:string) => request<{voices:SpeechVoice[]}>(`/tts/voices?language=${encodeURIComponent(language)}`),
  synthesizeSpeech: (text:string,language:string,voiceId:string) => rawAudioRequest('/tts/synthesize',{method:'POST',body:JSON.stringify({text,language,voiceId})}),
  recognizeSpeech: (audio:Blob,language:string) => {
    const form=new FormData()
    form.append('audio',audio,audio.type.includes('mp4')?'linguaai-recording.mp4':'linguaai-recording.webm')
    return request<{text:string}>(`/asr/recognize?language=${encodeURIComponent(language)}`,{method:'POST',body:form})
  },
  overview: () => request<ProgressOverview>('/progress/overview')
}
