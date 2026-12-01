# LinguaAI — MVP Scope and Delivery Boundaries

## Product goal

Deliver a dependable capstone MVP where a learner can create an account, practice a language with a locally hosted AI tutor using text or microphone input, hear tutor replies when a compatible Piper voice is installed, and review saved practice activity.

## Included in this release

- Registration, login, refresh session, logout.
- User language and proficiency preferences.
- Protected conversation sessions and message history.
- Local Ollama tutor using the official Llama 3.2 3B model by default.
- Local microphone transcription using faster-whisper tiny / CPU INT8.
- Local Piper text-to-speech for the configured installed voice catalogue.
- Internal storage of voice transcripts with filtering from visible learner chat bubbles.
- Activity overview from saved user messages and sessions.
- Docker Compose local deployment.
- Vercel static frontend deployment with same-origin API proxy.
- Caddy reverse proxy for a remote Docker backend.
- Optional Cloudflare Quick Tunnel workflow for a temporary zero-cost demo endpoint.

## Explicitly outside this MVP

These features are future phases and must not be presented as available until implemented and tested:

- Automated grammar error extraction and grammar score.
- Persistent vocabulary learning / spaced repetition.
- Validated audio-based pronunciation scoring.
- Official or validated CEFR assessment.
- Personalized movie and web-series recommendation engine.
- Redis/BullMQ analytics worker.
- Full-duplex, interruptible, low-latency audio streaming.
- Guaranteed 10–50 simultaneous AI inference sessions.
- Managed production database, automated offsite backups, and formal security audit.

## Deployment boundary

Vercel hosts the static frontend and a short-lived API proxy only. It does not host the local LLM, Whisper, Piper, or PostgreSQL. Those services run on a separate Docker host. For a no-cost pilot, that host can be the developer's own computer exposed through a temporary Cloudflare Quick Tunnel; it must remain online and the tunnel URL may change.

## Acceptance criteria

1. A user can register, log in, refresh the browser, and remain authenticated through the refresh-cookie proxy.
2. A user can create a conversation and exchange text messages with the configured local LLM.
3. A user can submit microphone audio to the local speech service and receive a tutor response; the learner's voice transcript is not rendered as a normal chat bubble.
4. Tutor audio can be synthesized and played for an installed supported Piper voice.
5. Conversations and user preferences persist in PostgreSQL after container restarts.
6. The activity overview reflects saved sessions/messages and does not claim proficiency scores without actual evaluation data.
7. Local Docker Compose configuration validates and starts on a machine with Docker and sufficient resources.
8. Vercel frontend can reach the remote API through the configured same-origin proxy.
9. The README identifies resource constraints and unimplemented roadmap features honestly.
