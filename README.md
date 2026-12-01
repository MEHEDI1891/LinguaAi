# LinguaAI

LinguaAI is a local-first AI language-practice application. It provides account registration, learner preferences, saved text/voice practice sessions, a local LLM tutor, local speech recognition, and local text-to-speech for installed Piper voices.

This repository is designed for a CPU-only pilot. The default stack uses the official Llama 3.2 3B model through Ollama, faster-whisper `tiny` in INT8 mode, Piper TTS, PostgreSQL, Express, React, and Docker Compose.

> **Capacity:** start with one simultaneous voice-inference session. Ten to fifty signed-in or dashboard users are not the same as ten to fifty simultaneous AI voice sessions. Benchmark your actual machine before raising concurrency.

## 1. Deployment model

The recommended low-cost deployment is split:

- **Frontend:** Vercel static hosting (`*.vercel.app` free subdomain).
- **Backend/API:** Dockerized Express service on a machine you control.
- **AI inference:** Ollama + Llama 3.2 3B on that Docker host.
- **Speech:** faster-whisper + Piper on that Docker host.
- **Database:** PostgreSQL on that Docker host.
- **Public backend ingress:** Caddy, optionally exposed using a Cloudflare Quick Tunnel for a temporary no-cost pilot.

Vercel does **not** run the Ollama model, Whisper, Piper, or the persistent PostgreSQL service. The backend machine must remain online. A Vercel domain gives you a frontend address; it does not provide free AI compute or a persistent backend.

See [DEPLOYMENT.md](DEPLOYMENT.md) for the Vercel + Docker + tunnel setup and the persistent-domain setup.

## 2. Current application scope

Implemented in this repository:

- React + TypeScript + Vite web client.
- Express + TypeScript API.
- Registration, login, refresh-token sessions, and logout.
- PostgreSQL persistence through Prisma.
- User profile and target-language preferences.
- Protected chat sessions and saved messages.
- Local Ollama tutor using the configured LLM model.
- Backend-controlled LinguaAI identity response.
- faster-whisper microphone transcription.
- Piper speech synthesis for installed supported voices.
- Voice-originated learner transcripts retained for context but filtered from normal chat bubbles.
- Activity/progress overview based on saved session messages.
- Docker Compose local deployment.
- Vercel same-origin API proxy and Caddy backend ingress configuration.

Not included as completed production features:

- Automated grammar/vocabulary analytics pipeline.
- Validated pronunciation scoring.
- CEFR proficiency assessment.
- Movie/series recommendation engine.
- Redis/BullMQ analytics workers.
- Full-duplex streaming voice conversation.
- Guaranteed 10–50 simultaneous voice sessions.

The progress screen is an activity summary, not a certified language assessment. Do not represent planned features as implemented.

## 3. Requirements

- Windows 10/11 with WSL 2, macOS, or Linux.
- Docker Desktop / Docker Engine with Compose v2.
- 8 GB RAM minimum for the pilot profile; more is recommended.
- 8–12 GB free disk space for images, model caches, and voice files.
- Microphone-enabled modern browser.
- Internet access during first model/voice downloads.

## 4. Local quick start

### Windows PowerShell

```powershell
Copy-Item .env.example .env
Copy-Item server/.env.example server/.env
Copy-Item client/.env.example client/.env
```

Edit `server/.env` and replace `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` with different random values of at least 32 characters. Then:

```powershell
docker compose config
docker compose up -d --build
docker compose exec ollama ollama pull llama3.2:3b
docker compose ps
```

### Linux/macOS

```bash
cp .env.example .env
cp server/.env.example server/.env
cp client/.env.example client/.env
# Replace JWT secrets in server/.env before using real accounts.
docker compose config
docker compose up -d --build
docker compose exec ollama ollama pull llama3.2:3b
docker compose ps
```

Open **http://localhost:5173**.

For microphone access from another device on the same network, plain HTTP on a
LAN IP is blocked by browsers. Set `LINGUAAI_LAN_HOSTNAME` in `.env` to this
computer's LAN IP, then run:

```powershell
docker compose -f docker-compose.yml -f docker-compose.lan.yml up -d
```

Open `https://<LINGUAAI_LAN_HOSTNAME>`. Because the LAN profile uses Caddy's
private certificate authority, export and install its root certificate on each
client device before opening the page:

```powershell
docker cp linguaai-caddy-lan:/data/caddy/pki/authorities/local/root.crt .\deploy\caddy-lan-root.crt
```

On Windows, import `deploy\caddy-lan-root.crt` into **Trusted Root Certification
Authorities**. On a phone or another computer, install the same certificate as
a trusted CA. Then reload the HTTPS page; the mic button will request normal
browser microphone permission.

- API health: http://localhost:4000/api/v1/health
- Speech UI: http://localhost:5000/gradio/
- Ollama: http://localhost:11434 (loopback only)
- PostgreSQL: localhost:5432 (loopback only)

The `ollama-init` service also checks and downloads the configured model on first startup. Manual pull is provided as a recovery/verification command.

## 5. Model configuration

Root `.env`:

```env
OLLAMA_MODEL=llama3.2:3b
WHISPER_MODEL=tiny
OLLAMA_TIMEOUT_MS=180000
```

The model name is passed to both the initializer and API. Keep only one model loaded at a time.

The initial speech profile uses faster-whisper `tiny`, CPU, INT8. Piper voices are downloaded into a persistent named volume. Voice availability depends on successful downloads and the configured catalogue; unsupported languages remain text-only for TTS.

## 6. Vercel deployment

The repository includes `vercel.json` and `api/proxy/[...path].ts`.

In Vercel, import the Git repository and set:

- Root directory: repository root.
- Framework preset: Vite.
- Install command: `npm ci`.
- Build command: `npm run build -w client`.
- Output directory: `client/dist`.

Set these Vercel environment variables:

```env
VITE_API_URL=/api/v1
LINGUAAI_BACKEND_URL=https://YOUR-PUBLIC-BACKEND-ORIGIN
VITE_VOICE_UI_URL=https://YOUR-PUBLIC-BACKEND-ORIGIN/gradio/
```

The Vercel proxy forwards `/api/v1/*` to the Docker backend and preserves refresh cookies. This avoids depending on cross-site browser cookies for the normal API flow.

The serverless proxy has a 55-second upstream timeout and is configured for a 60-second function limit. A slow CPU inference request may exceed the free plan's execution limit. If this happens, use a persistent API hostname and a hosting path that supports longer requests, or improve inference latency. Check your current Vercel plan limits before deployment.

## 7. Zero-cost backend pilot with Cloudflare Quick Tunnel

If you do not have a VPS, you can run Docker on your own computer and expose the backend through a temporary Cloudflare Quick Tunnel. Your computer must remain powered on and connected to the internet.

1. Set `CLIENT_ORIGIN` in root `.env` to the exact Vercel production origin, for example `https://linguaai-example.vercel.app` (no trailing slash).
2. Set `NODE_ENV=production` in root `.env`.
3. Replace the JWT secrets in `server/.env`.
4. Start the remote/tunnel Compose profile:

   ```bash
   docker compose -f docker-compose.yml -f docker-compose.tunnel.yml up -d --build
   ```

5. Install `cloudflared` on the Docker host and run:

   ```bash
   cloudflared tunnel --url http://localhost:8787
   ```

6. Copy the generated `https://....trycloudflare.com` URL into Vercel:

   ```env
   LINGUAAI_BACKEND_URL=https://....trycloudflare.com
   VITE_VOICE_UI_URL=https://....trycloudflare.com/gradio/
   ```

7. Redeploy the Vercel frontend.

The Quick Tunnel URL is temporary and can change after restart. Update both Vercel variables and redeploy when it changes. This is suitable for demos and testing, not stable production hosting.

## 8. Persistent backend domain

If you have a public Docker host and a DNS hostname pointing to it, use the remote Caddy profile:

1. Set `LINGUAAI_DOMAIN=api.your-domain.example` in root `.env`.
2. Set `CLIENT_ORIGIN` to the Vercel frontend origin and `NODE_ENV=production`.
3. Open inbound TCP ports 80 and 443 on the host/firewall.
4. Start:

   ```bash
   docker compose -f docker-compose.yml -f docker-compose.remote.yml up -d --build
   ```

5. Set the Vercel variables as shown in section 6, using `https://api.your-domain.example` as the backend origin.

Caddy obtains HTTPS certificates when DNS and network access are configured correctly. Do not expose PostgreSQL or Ollama publicly.

## 9. Database and persistent storage

Prisma migrations run when the API container starts. Named volumes retain:

- `linguaai_pgdata` — PostgreSQL data.
- `linguaai_ollama_data` — downloaded LLM models.
- `linguaai_voice_data` — Whisper cache and Piper voice files.

Do not run `docker compose down -v` unless you intend to delete all persistent database/model/voice data.

## 10. Useful commands

```bash
docker compose ps
docker compose logs -f server
docker compose logs -f speech
docker compose logs -f ollama
docker compose logs ollama-init
docker compose restart server
docker compose down
```

Destructive volume removal (deletes persisted data):

```bash
docker compose down -v
```

## 11. Troubleshooting

**Model missing:** `docker compose exec ollama ollama pull llama3.2:3b`, then `docker compose restart server`.

**Ollama unhealthy:** inspect `docker compose logs ollama`; check available memory and disk space.

**API unhealthy:** inspect `docker compose logs server db ollama-init`; confirm `.env` files exist and JWT secrets are valid.

**Vercel API returns 503:** set `LINGUAAI_BACKEND_URL` in Vercel and redeploy.

**Vercel proxy returns 502:** verify the Docker backend/tunnel is running and publicly reachable.

**Vercel proxy returns 504:** the request exceeded the serverless proxy timeout; reduce inference latency or use a persistent API route with longer request support.

**Microphone iframe does not send a transcript:** verify `VITE_VOICE_UI_URL`, `CLIENT_ORIGIN`, and the public `/gradio/` route; redeploy after changing Vercel build variables.

**Microphone unavailable:** grant browser microphone permission and use localhost or HTTPS.

**Voice model missing:** inspect `docker compose logs speech`; restart speech after network access is restored to retry the configured downloads.

**Port conflict:** change host-side port mappings in `docker-compose.yml` and update any corresponding local browser URLs.

## 12. Security and privacy

- Never commit `.env`, `server/.env`, or `client/.env`.
- Use unique random JWT secrets; never reuse example values.
- Keep PostgreSQL and Ollama private.
- Use HTTPS for public access.
- Review data retention and backups before real users use the service.
- Do not log passwords, tokens, or private learner transcripts.
- This is a capstone/pilot deployment and has not undergone a formal security audit.

## 13. Verification status

Source-level TypeScript checks, Python syntax compilation, JSON parsing, and Compose YAML parsing were run during packaging. Full npm tests, production bundling, Docker image builds, container startup, model download, and browser end-to-end tests could not be completed in the build environment because dependency installation/network access and Docker were unavailable. Run the commands above on the deployment machine and review the CI results before public use.

**Public microphone endpoint warning:** The current Gradio microphone iframe is reachable at the public backend `/gradio/` route and does not yet share LinguaAI's JWT authentication. This is a demo-only setup. Before opening it to untrusted users, protect `/gradio/` with an access-control layer or replace it with an authenticated audio-upload endpoint. The Caddy configuration does not publish the speech service's internal synthesis/voice-list/health routes.
