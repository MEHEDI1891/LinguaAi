# LinguaAI — System Architecture

**Document type:** System architecture and technical design  
**Project:** LinguaAI  
**Architecture basis:** `LinguaAI_Rebuilt_Reviewed.zip`  
**Deployment profile:** Docker Compose, CPU-only, 8 GB RAM  
**Primary LLM:** Llama 3.2 3B through Ollama  
**Status:** Describes the rebuilt repository's active implementation and clearly separates implemented capabilities from planned work.

---

## 1. System Overview

LinguaAI is a local-first, AI-powered language-practice application. A learner registers, configures their learning language and proficiency level, and practices through text chat or microphone-based speech input. The application uses a local LLM for tutor responses, faster-whisper for speech recognition, and Piper for speech synthesis when a compatible voice model is installed.

The current repository is a local pilot implementation. It is not yet the complete production platform described in the broader product roadmap. In particular, production-grade grammar/vocabulary analytics, validated pronunciation scoring, CEFR assessment, content recommendations, background analytics workers, and full-duplex streaming are not implemented.

### Architecture goals

- Run without a paid hosted inference API.
- Keep the LLM and speech processing local to the Docker host.
- Separate the browser UI, application API, database, LLM runtime, and speech service.
- Persist users, sessions, messages, and refresh-token records.
- Keep voice transcripts available for conversation context while filtering them from ordinary visible chat bubbles.
- Operate conservatively on an 8 GB CPU-only machine.

---

## 2. High-Level Architecture

```mermaid
flowchart TB
    U[ Learner / Browser ]
    FE[ React + Vite Client ]
    API[ Express + TypeScript API ]
    DB[(PostgreSQL)]
    O[ Ollama ]
    L[ Llama 3.2 3B ]
    SP[ Speech Service ]
    STT[ faster-whisper STT ]
    TTS[ Piper TTS ]

    U --> FE
    FE -->|REST API| API
    API -->|Prisma ORM| DB
    API -->|Ollama HTTP API| O
    O --> L
    FE -->|Speech UI / local speech endpoints| SP
    SP --> STT
    API -->|TTS requests| SP
    SP --> TTS
    API -->|Tutor response and session data| FE
```

### Main components

| Component | Technology | Responsibility | Current status |
|---|---|---|---|
| Web client | React, TypeScript, Vite | User interface, authentication screens, chat, settings and activity views | Implemented |
| Application API | Node.js, Express, TypeScript | Authentication, sessions, chat, progress overview, TTS coordination | Implemented |
| ORM | Prisma | Typed database access and migrations | Implemented |
| Database | PostgreSQL 16 Alpine | Persistent user and conversation data | Implemented |
| LLM runtime | Ollama 0.6.8 image | Local model serving | Configured in Compose |
| LLM | Llama 3.2 3B by default | Generates tutor responses | Configured; model is pulled by initializer |
| Speech service | Python, Gradio | Local microphone UI and speech endpoints | Implemented |
| Speech recognition | faster-whisper, tiny by default | Converts microphone audio to internal text | Implemented |
| Speech synthesis | Piper | Generates spoken tutor output for installed voices | Implemented, voice-dependent |
| Container orchestration | Docker Compose | Builds, starts, connects and persists services | Configured |

---

## 3. Runtime and Deployment Architecture

The active Compose stack contains six services:

1. `db`
2. `ollama`
3. `ollama-init`
4. `speech`
5. `server`
6. `client`

```mermaid
flowchart TB
    subgraph HOST["Host machine — Docker Engine / Docker Desktop"]
        subgraph COMPOSE["Docker Compose project"]
            CLIENT["client\nReact + Vite\nHost port 5173"]
            SERVER["server\nExpress API\nHost port 4000"]
            SPEECH["speech\nGradio + faster-whisper + Piper\nHost port 5000"]
            OLLAMA["ollama\nOllama model runtime\nHost port 11434"]
            INIT["ollama-init\nOne-shot model availability check / pull"]
            DB[("db\nPostgreSQL 16\nHost port 5432")]
        end
        V1[("linguaai_pgdata")]
        V2[("linguaai_ollama_data")]
        V3[("linguaai_voice_data")]
    end

    CLIENT --> SERVER
    CLIENT --> SPEECH
    SERVER --> DB
    SERVER --> OLLAMA
    SERVER --> SPEECH
    INIT --> OLLAMA
    DB --- V1
    OLLAMA --- V2
    SPEECH --- V3
```

### Compose startup dependencies

- `db` becomes healthy after PostgreSQL accepts readiness checks.
- `ollama` becomes healthy after the Ollama CLI can list models.
- `ollama-init` waits for Ollama, then checks the configured model and pulls it if missing.
- `speech` starts the Gradio/faster-whisper/Piper service and has an HTTP health check.
- `server` waits for the database, successful model initialization, and healthy speech service. It runs Prisma migrations before starting the API.
- `client` waits for the API health check.

### Published local ports

| Host address | Container service | Purpose |
|---|---|---|
| `127.0.0.1:5173` | `client:5173` | Web application |
| `127.0.0.1:4000` | `server:4000` | REST API |
| `127.0.0.1:5000` | `speech:5000` | Gradio and speech endpoints |
| `127.0.0.1:11434` | `ollama:11434` | Local Ollama API |
| `127.0.0.1:5432` | `db:5432` | PostgreSQL |

**Security note:** Published ports are bound to loopback in the supplied Compose configuration. This is appropriate for local development but is not a production reverse-proxy/HTTPS deployment. Do not expose the database or Ollama publicly.

### Persistent volumes

| Volume | Data |
|---|---|
| `linguaai_pgdata` | PostgreSQL database files |
| `linguaai_ollama_data` | Downloaded Ollama models |
| `linguaai_voice_data` | Downloaded Piper voice files and speech data |

Do not use `docker compose down -v` unless intentionally deleting persistent database, model, and voice data.

---

## 4. Frontend Architecture

The client is a React + TypeScript + Vite single-page application.

### Responsibilities

- Render authentication and application views.
- Collect learner profile and practice preferences.
- Display chat sessions and tutor messages.
- Submit text messages to the API.
- Provide access to microphone/speech functionality.
- Display saved conversation history and activity/progress information.
- Keep voice-originated learner transcripts out of normal visible chat bubbles.

### Client-to-service communication

| Interaction | Destination |
|---|---|
| Login, registration, profile and chat | Express API at `/api/v1` |
| Speech interface and microphone interaction | Speech service at `http://localhost:5000` |
| Tutor text and session history | Express API |
| Voice selection and synthesis requests | Express API TTS routes, which coordinate with speech service |

The client environment template controls the API and speech UI URLs. In the supplied local configuration, these point to localhost host ports.

---

## 5. Backend API Architecture

The API is an Express + TypeScript service. Prisma provides database access.

### Responsibilities

- Validate and process authentication requests.
- Create and refresh authenticated sessions using refresh-token records.
- Enforce authenticated access to protected resources.
- Create, list, retrieve, and delete chat sessions.
- Accept chat messages and request tutor responses from Ollama.
- Coordinate text-to-speech requests with the speech service.
- Provide a progress/activity overview.
- Check service and AI readiness.

### Current API surface

The following routes are present in the rebuilt server source:

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/v1/health` | Service and AI health/readiness |
| `GET` | `/api/v1/tts/voices` | List available speech voices |
| `POST` | `/api/v1/tts/synthesize` | Request speech synthesis |
| `POST` | `/api/v1/chat/sessions` | Create a chat session |
| `GET` | `/api/v1/chat/sessions` | List the authenticated user's sessions |
| `GET` | `/api/v1/chat/sessions/:id` | Retrieve a session and its messages |
| `DELETE` | `/api/v1/chat/sessions/:id` | Delete an owned session |
| `POST` | `/api/v1/chat/sessions/:id/messages` | Submit a message and receive a tutor response |
| `POST` | `/api/v1/chat/sessions/:id/end` | End a session |
| `GET` | `/api/v1/progress/overview` | Retrieve activity/progress overview |

Authentication routes are implemented in the authentication module. Consult the current server source or API implementation for the exact route paths and request schemas before generating an API client; do not infer route names from this architecture document.

### Request flow: text conversation

```mermaid
sequenceDiagram
    actor Learner
    participant UI as React Client
    participant API as Express API
    participant DB as PostgreSQL
    participant LLM as Ollama / Llama 3.2

    Learner->>UI: Enter message
    UI->>API: POST chat session message
    API->>DB: Verify session ownership and load context
    DB-->>API: Session and prior messages
    API->>LLM: Send conversation context
    LLM-->>API: Tutor response
    API->>DB: Persist conversation turn(s)
    API-->>UI: Return tutor response
    UI-->>Learner: Display tutor response
```

---

## 6. AI and Model Architecture

### 6.1 LLM: Ollama + Llama 3.2

The default model is configured by the root `.env` variable:

```env
OLLAMA_MODEL=llama3.2:3b
```

The API reaches Ollama using the internal Compose hostname:

```text
http://ollama:11434
```

Ollama configuration in Compose constrains model serving:

- One parallel inference request.
- One loaded model.
- Bounded request queue.
- Model keep-alive of 10 minutes.
- Container memory and CPU limits.

The one-shot `ollama-init` service checks whether the configured model exists and pulls it when absent. Model files are retained in `linguaai_ollama_data`.

The application can be configured to use another compatible Ollama model by changing `OLLAMA_MODEL`, but the model must be available locally and must fit the host's resource budget.

### 6.2 Speech recognition: faster-whisper

The speech container runs faster-whisper with:

```env
WHISPER_MODEL=tiny
```

The tiny model is the initial CPU-oriented profile for an 8 GB machine. The speech service accepts microphone audio and produces transcription for application use.

The transcript is treated as internal conversation input. The client filters voice-originated messages from ordinary chat bubbles; it should not display the learner's speech transcript as if it were a typed message.

### 6.3 Speech synthesis: Piper

Piper provides local text-to-speech. The speech container downloads a starter set of voice model files into the persistent voice-data volume.

Voice availability depends on successful downloads and the installed voice catalogue. The current starter catalogue includes English, Spanish, French, and German voices when their model files are available.

Japanese and Bengali TTS are not enabled in this build. Bengali microphone transcription is supported according to the project README. Do not assume that STT availability means TTS availability.

If voice model download fails, text chat and speech recognition should remain usable; synthesis is limited to installed voices.

---

## 7. Voice Interaction Architecture

The current implementation provides microphone-based speech interaction through the speech service and tutor speech synthesis through the API/speech integration. It is not a full-duplex, low-latency streaming voice system.

```mermaid
flowchart TD
    A[Learner opens microphone interface] --> B[Browser records audio]
    B --> C[Speech service]
    C --> D[faster-whisper transcription]
    D --> E[Internal transcript]
    E --> F[Application conversation context]
    F --> G[Ollama / Llama 3.2]
    G --> H[Tutor response text]
    H --> I[Piper synthesis request]
    I --> J[Generated speech audio]
    J --> K[Browser playback]
    E --> L[Conversation persistence / context]
```

### Transcript visibility rule

- Voice transcripts may be stored as messages with `inputType=voice`.
- The application uses them as conversation context.
- Voice-originated learner messages are filtered from visible chat bubbles.
- Tutor responses remain visible to the learner.

### Current limitations

- This is not a continuous full-duplex audio stream.
- Do not claim interruption handling or streaming speech unless verified in the running implementation.
- Voice synthesis depends on a compatible downloaded Piper model.
- Voice support differs by language.

---

## 8. Data Architecture

Prisma schema is the source of truth for the current relational data model.

```mermaid
erDiagram
    USER ||--o{ SESSION : owns
    USER ||--o{ REFRESH_TOKEN : has
    SESSION ||--o{ MESSAGE : contains
    SESSION ||--o| EVALUATION : may_have

    USER {
        string id PK
        string name
        string email UK
        string passwordHash
        string nativeLanguage
        string targetLanguage
        string level
        datetime createdAt
    }

    SESSION {
        string id PK
        string userId FK
        string language
        string topic
        datetime createdAt
        datetime endedAt
    }

    MESSAGE {
        string id PK
        string sessionId FK
        string role
        text content
        string inputType
        datetime createdAt
    }

    EVALUATION {
        string id PK
        string sessionId FK_UK
        float grammarScore
        float vocabularyScore
        float fluencyScore
        float communicationScore
        text feedback
        datetime createdAt
    }

    REFRESH_TOKEN {
        string id PK
        string userId FK
        string tokenHash UK
        datetime expiresAt
        datetime revokedAt
        datetime createdAt
    }
```

### Current entities

| Entity | Purpose |
|---|---|
| `User` | Account, password hash, language preferences and proficiency level |
| `Session` | User-owned practice conversation |
| `Message` | Conversation content, role, input type and timestamp |
| `Evaluation` | Optional session evaluation record |
| `RefreshToken` | Hashed refresh-token record and revocation/expiry metadata |

### Data ownership and persistence

- A user can own multiple sessions.
- A session contains multiple messages.
- A session may have an evaluation record.
- Refresh-token records belong to a user.
- Foreign keys and cascade rules are defined in the Prisma schema.
- PostgreSQL data persists in `linguaai_pgdata`.

**Important:** The presence of an `Evaluation` table does not mean the analytics pipeline is complete. The repository README explicitly lists asynchronous grammar/vocabulary analytics, validated pronunciation scoring, and CEFR assessment as not implemented production features.

---

## 9. Security and Network Boundaries

### Current security-related mechanisms

- Password hashing and authentication logic are implemented in the server authentication module.
- Refresh-token records are stored as token hashes.
- Protected chat and profile-related operations use authenticated API access.
- Session access is checked against the authenticated user.
- Database and Ollama host ports are bound to loopback in the provided Compose configuration.
- Environment-specific secrets are supplied through environment files rather than source code.

### Deployment hardening still required

Before public deployment:

- Configure HTTPS and a production reverse proxy.
- Replace example JWT secrets with strong unique secrets.
- Configure production CORS origins.
- Review cookie settings and token lifecycle.
- Add database backup and restore automation.
- Review rate limits and upload limits.
- Add monitoring and alerting.
- Avoid exposing PostgreSQL, Ollama, or internal speech administration endpoints publicly.
- Review transcript/audio retention and deletion behavior.

The current Compose file is a local pilot configuration, not a security-audited production deployment.

---

## 10. Resource and Capacity Design

The Compose file applies container memory/CPU ceilings. These limits are configuration constraints, not measured resource guarantees.

| Service | Compose memory limit | CPU limit |
|---|---:|---:|
| PostgreSQL | 512 MB | Not explicitly set |
| Ollama | 2,300 MB | 2.0 |
| Speech | 2,200 MB | 1.5 |
| API | 768 MB | 1.0 |
| Client | 384 MB | 0.5 |
| Ollama initializer | One-shot task | Not explicitly set |

### Capacity assumptions

- Target machine: 8 GB RAM, CPU only.
- Use Llama 3.2 3B and faster-whisper tiny initially.
- Expect one active voice inference at a time as the safe starting point.
- Multiple signed-in users or users browsing dashboards are not equivalent to simultaneous AI voice inference.
- Measure CPU, memory, latency, queueing, and failures before raising concurrency.

Do not advertise 10–50 simultaneous voice sessions on this hardware without successful load testing.

---

## 11. Configuration and Installation

### Main configuration

Root `.env` includes the Compose-level configuration such as:

- PostgreSQL database name/user/password.
- Ollama model name.
- Whisper model selection.
- Client origin and local service URLs.
- Ollama timeout.

`server/.env` contains API secrets and server-specific settings. `client/.env` contains client build-time settings.

Copy the templates before starting:

```powershell
Copy-Item .env.example .env
Copy-Item server/.env.example server/.env
Copy-Item client/.env.example client/.env
```

On Linux/macOS:

```bash
cp .env.example .env
cp server/.env.example server/.env
cp client/.env.example client/.env
```

Replace example JWT secrets before using real accounts.

### Start the stack

```bash
docker compose config
docker compose up -d --build
```

Check the model:

```bash
docker compose exec ollama ollama list
```

Pull the default model manually if required:

```bash
docker compose exec ollama ollama pull llama3.2:3b
```

Inspect service state and logs:

```bash
docker compose ps
docker compose logs -f server
docker compose logs -f speech
docker compose logs -f ollama
docker compose logs ollama-init
```

### Local application URLs

- Client: `http://localhost:5173`
- API health: `http://localhost:4000/api/v1/health`
- Speech UI: `http://localhost:5000`
- Ollama: `http://localhost:11434` (local only)
- PostgreSQL: `localhost:5432` (local only)

---

## 12. Failure Handling and Operational Considerations

| Failure | Expected operational response |
|---|---|
| Ollama model missing | Model initializer pulls configured model; manual `ollama pull` command is documented |
| Ollama unavailable | API health/readiness fails; inspect Ollama logs and available memory |
| Speech voice download fails | STT/text chat may remain available; only installed TTS voices can be used |
| Microphone permission denied | Browser must be granted microphone permission; use localhost or HTTPS |
| Database unavailable | API waits on database health dependency and cannot serve normal data operations |
| Port conflict | Change host-side port mapping and corresponding client URLs |
| Low memory | Reduce model/service load; do not increase inference concurrency blindly |

---

## 13. Implemented vs. Planned Capabilities

This distinction is important for accurate project documentation and demonstrations.

### Implemented in the rebuilt repository

- React/Vite client.
- Express + TypeScript API.
- Prisma + PostgreSQL persistence.
- Registration/login and refresh-token session handling.
- Protected chat sessions.
- Local Ollama text tutor.
- Llama 3.2 3B as the default configured model.
- Local faster-whisper transcription.
- Piper TTS for installed configured voices.
- Saved chat history.
- Profile/language settings.
- Activity/progress overview endpoint.
- Voice transcript filtering from visible chat bubbles.
- Docker Compose services and persistent volumes.
- Model initialization/pull step.

### Not implemented as production features

- Asynchronous grammar and vocabulary analytics.
- Validated pronunciation scoring.
- CEFR proficiency assessment.
- Movie and web-series recommendation engine.
- Redis/BullMQ background analytics worker.
- Full-duplex streaming voice.
- Guaranteed 10–50 concurrent AI voice sessions.
- Public production deployment with HTTPS, monitoring, backups and hardened operations.

---

## 14. Planned Target Architecture

The following diagram is a future extension, not a description of the currently active Compose stack.

```mermaid
flowchart TB
    WEB[React Client]
    API[Express API]
    DB[(PostgreSQL)]
    REDIS[(Redis)]
    WORKER[Analytics Worker]
    LLM[Ollama / Local LLM]
    SPEECH[Speech Service]
    CONTENT[Optional Content Metadata Provider]

    WEB --> API
    API --> DB
    API --> LLM
    API --> SPEECH
    API -->|enqueue completed-session analysis| REDIS
    REDIS --> WORKER
    WORKER -->|read transcripts / write insights| DB
    API -->|read precomputed insights| DB
    API --> CONTENT
```

Potential future additions:

- Redis and BullMQ for queued session analysis.
- Grammar error and vocabulary progress tables.
- Audio-derived fluency metrics.
- Validated pronunciation assessment.
- Evidence-based CEFR estimates with disclaimers.
- Learning recommendation engine.
- Optional movie/series metadata integration.
- Caddy reverse proxy and HTTPS for public hosting.
- Monitoring, backups, and deployment automation.

These additions should be implemented and tested before they are described as available features.

---

## 15. Architecture Decision Summary

| Decision | Rationale |
|---|---|
| React + Vite | Browser-based interactive learning client |
| Express + TypeScript | API and application orchestration |
| Prisma | Typed database access and schema migrations |
| PostgreSQL | Persistent relational user/session/message data |
| Ollama | Local model runtime without hosted inference API |
| Llama 3.2 3B | Configured model profile for the CPU-only pilot |
| faster-whisper tiny | Lower-resource initial STT profile |
| Piper | Local TTS with downloadable voice models |
| Docker Compose | Repeatable local multi-service deployment |
| Named volumes | Preserve database, LLM models and voice models |
| One active inference session initially | Conservative capacity profile for 8 GB CPU-only hardware |

---

## 16. References Within the Project

Use these repository files as implementation sources when maintaining or extending the architecture:

- `docker-compose.yml` — active service topology, ports, volumes, health checks and resource limits.
- `.env.example` — Compose-level configuration.
- `server/.env.example` — API configuration template.
- `client/.env.example` — client configuration template.
- `client/src/App.tsx` — main client UI and visible chat behavior.
- `client/src/api.ts` — client API integration.
- `client/src/voice.ts` — client voice integration helpers.
- `server/src/server.ts` — API routes and application startup.
- `server/src/auth.ts` — authentication implementation.
- `server/src/services/ai.service.ts` — LLM integration.
- `server/src/services/speech.service.ts` — speech-service integration.
- `server/prisma/schema.prisma` — current database schema.
- `server/prisma/migrations/` — database migrations.
- `tts/app.py` — speech service.
- `tts/download_voices.py` — Piper voice download setup.
- `README.md` — installation instructions and declared feature limitations.
- `REVIEW_AND_CHANGES.md` — rebuild notes.

---

**Document status:** This architecture is grounded in the rebuilt ZIP's current README, Docker Compose configuration, Prisma schema, and source layout. Where a capability is not present in those sources, it is explicitly labelled planned or not implemented rather than assumed.

---

## 17. Vercel and remote-backend deployment adaptation

The application now includes a deployment path that keeps the inference stack outside Vercel:

```mermaid
flowchart LR
    B[Browser] --> V[Vercel React static site]
    V --> P[Vercel API proxy /api/v1]
    P -->|HTTPS| C[Caddy on Docker host]
    C --> A[Express API]
    C --> G[Gradio speech UI]
    A --> D[(PostgreSQL)]
    A --> O[Ollama / Llama 3.2]
    A --> S[Speech service]
    S --> W[faster-whisper]
    S --> T[Piper]
```

- `VITE_API_URL=/api/v1` keeps browser API calls same-origin with the Vercel frontend.
- `api/proxy/[...path].ts` forwards `/api/v1/*` calls to `LINGUAAI_BACKEND_URL` and relays refresh cookies.
- `VITE_VOICE_UI_URL` points the microphone iframe directly to the public backend's `/gradio/` route.
- `deploy/Caddyfile` routes API and Gradio traffic to the private Docker services.
- `docker-compose.remote.yml` adds Caddy for a persistent domain.
- `docker-compose.tunnel.yml` adds Caddy on loopback port 8787 for a Cloudflare Quick Tunnel demo.

Vercel hosts neither the local LLM nor speech inference nor PostgreSQL. A separately running Docker host remains required. The Vercel proxy has a bounded request timeout; slow CPU inference may exceed serverless execution limits. See `DEPLOYMENT.md` for exact environment variables and commands.
