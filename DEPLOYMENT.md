# LinguaAI Deployment Guide

This project uses a split deployment so the React website can live on Vercel while Ollama, faster-whisper, Piper, and PostgreSQL run on a separate Docker host.

> **Important:** Vercel hosts the frontend and a small API proxy. It does not run the local Llama model, Whisper, Piper, or PostgreSQL. The Docker backend must stay online and reachable for sign-in, chat, speech, and saved history to work.

## Deployment options

### Option A — Vercel frontend + your own PC as a zero-cost pilot backend

This is the lowest-cost way to test the complete product if you already have a computer with Docker and 8 GB RAM. Your PC must remain powered on and connected to the internet while the application is in use.

1. Deploy the frontend to Vercel from the repository root.
2. In Vercel project settings, set:
   - `VITE_API_URL` = `/api/v1`
   - `VITE_VOICE_UI_URL` = the public backend URL followed by `/gradio/` (set this after creating the tunnel)
   - `LINGUAAI_BACKEND_URL` = the public backend origin (set this after creating the tunnel)
3. In the root `.env` on your Docker machine, set `CLIENT_ORIGIN` to the exact Vercel production origin, for example `https://linguaai-example.vercel.app`. Do not include a trailing slash.
4. Set `NODE_ENV=production` in the root `.env` and replace the JWT secrets in `server/.env` with unique random values of at least 32 characters.
5. Start the backend stack:

   ```bash
   docker compose -f docker-compose.yml -f docker-compose.tunnel.yml up -d --build
   ```

6. Install `cloudflared` on the Docker host and start a Quick Tunnel:

   ```bash
   cloudflared tunnel --url http://localhost:8787
   ```

7. Copy the generated `https://....trycloudflare.com` URL. Set both Vercel variables:
   - `LINGUAAI_BACKEND_URL=https://....trycloudflare.com`
   - `VITE_VOICE_UI_URL=https://....trycloudflare.com/gradio/`
8. Redeploy the Vercel project so the `VITE_` variable is included in the frontend build.
9. Verify:
   - `https://YOUR-VERCEL-APP.vercel.app/api/v1/health`
   - `https://YOUR-VERCEL-APP.vercel.app/`
   - `https://YOUR-QUICK-TUNNEL.trycloudflare.com/gradio/`

The Quick Tunnel URL changes when the tunnel is restarted. If it changes, update `LINGUAAI_BACKEND_URL` and `VITE_VOICE_UI_URL` in Vercel and redeploy. Quick Tunnels are for testing, not a stable production endpoint.

### Option B — Vercel frontend + persistent backend domain

Use this when you have a public Docker host and a domain/subdomain that points to it.

1. Create an API hostname such as `api.your-domain.example` and point its DNS record to the Docker host.
2. Set the root `.env` values:

   ```env
   CLIENT_ORIGIN=https://YOUR-VERCEL-APP.vercel.app
   NODE_ENV=production
   LINGUAAI_DOMAIN=api.your-domain.example
   ```

3. Replace JWT secrets in `server/.env` with strong unique random values.
4. Open inbound TCP ports 80 and 443 on the host/firewall.
5. Start the backend:

   ```bash
   docker compose -f docker-compose.yml -f docker-compose.remote.yml up -d --build
   ```

6. Set Vercel environment variables:

   ```env
   VITE_API_URL=/api/v1
   VITE_VOICE_UI_URL=https://api.your-domain.example/gradio/
   LINGUAAI_BACKEND_URL=https://api.your-domain.example
   ```

7. Redeploy Vercel and verify the API health endpoint.

Caddy obtains and renews HTTPS certificates when DNS and ports are configured correctly. Do not publish PostgreSQL or Ollama ports to the public internet.

## Vercel project settings

- **Root directory:** repository root (not `client/`)
- **Build command:** `npm run build -w client`
- **Output directory:** `client/dist`
- **Install command:** `npm ci`
- **Framework preset:** Vite

`vercel.json` configures these build values and rewrites `/api/v1/*` to a Node serverless proxy. The proxy forwards requests and refresh cookies to `LINGUAAI_BACKEND_URL`, so the browser uses a same-origin `/api/v1` URL rather than relying on cross-site refresh cookies.

The proxy has a 55-second upstream timeout and the Vercel function is configured for 60 seconds. CPU-only local inference may exceed platform execution limits on slow hardware. If this happens, use a persistent API hostname and a deployment path that supports longer requests, or optimize the local model/runtime. Do not increase the timeout beyond the hosting plan's maximum.

## Local Docker development

```bash
cp .env.example .env
cp server/.env.example server/.env
cp client/.env.example client/.env
# Replace JWT secrets in server/.env before using real accounts.
docker compose config
docker compose up -d --build
docker compose exec ollama ollama pull llama3.2:3b
```

Open `http://localhost:5173`.

### Secure LAN microphone access

Browsers do not permit microphone capture from `http://<LAN-IP>`. For another
device on the same network, set `LINGUAAI_LAN_HOSTNAME` to the Docker host's
LAN IP or local DNS name and start the LAN HTTPS proxy:

```powershell
docker compose -f docker-compose.yml -f docker-compose.lan.yml up -d
```

Use `https://<LINGUAAI_LAN_HOSTNAME>` in the browser. The LAN profile uses
Caddy's internal certificate authority, so export its root certificate and
install it as a trusted CA on each client device:

```powershell
docker cp linguaai-caddy-lan:/data/caddy/pki/authorities/local/root.crt .\deploy\caddy-lan-root.crt
```

On Windows, import the file into **Trusted Root Certification Authorities**.
After the HTTPS page is trusted, the browser can show its normal microphone
permission prompt.

## Operational notes

- Default LLM: `llama3.2:3b`.
- Default STT: faster-whisper `tiny`, CPU INT8.
- TTS: Piper, only for installed voice models.
- Start with one active voice inference session on an 8 GB CPU-only machine.
- Multiple registered users do not imply multiple simultaneous voice inference sessions.
- Keep named Docker volumes. Do not run `docker compose down -v` unless you intend to erase database and model data.
- Use a backup plan before storing real learner data.
- The free Vercel domain covers the frontend only. It does not provide a free, always-on Ollama server or persistent database host.

## Troubleshooting

### Vercel API returns 503: backend is not configured

Set `LINGUAAI_BACKEND_URL` in Vercel to the public backend origin, then redeploy.

### Vercel API proxy returns 502

Check that the Docker backend is running and reachable from the public internet. Inspect `docker compose ps` and `docker compose logs -f server caddy` (or `docker compose logs -f server` when using the tunnel profile).

### Vercel API proxy returns 504

The backend took longer than the serverless proxy's 55-second timeout. Reduce inference time or use a persistent API host that does not proxy the model request through a short-lived serverless function.

### Microphone iframe does not send a transcript

Check `VITE_VOICE_UI_URL`, confirm it points to the public `/gradio/` URL, check `CLIENT_ORIGIN` exactly matches the Vercel origin, and redeploy the frontend after changing Vercel build variables.

### Login works but a page refresh signs the user out

Check that the proxy forwards `Set-Cookie` and `Cookie`, the Vercel request is same-origin `/api/v1`, and the backend is running with `NODE_ENV=production` over HTTPS.

## Public microphone endpoint warning

The current Gradio microphone interface is exposed at the backend `/gradio/` path so the Vercel page can embed it. The API's chat and TTS routes require LinguaAI authentication, but this standalone Gradio interface does not yet share the user's JWT session. Treat the Quick Tunnel/public Gradio endpoint as a demo-only surface. Before inviting untrusted public users, put `/gradio/` behind an access-control layer or replace the iframe flow with an authenticated audio-upload endpoint. The Caddy configuration intentionally does not publish the speech service's internal `/synthesize`, `/voices`, or `/info` routes.
