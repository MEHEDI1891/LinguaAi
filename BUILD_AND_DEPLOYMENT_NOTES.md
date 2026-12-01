# LinguaAI Build and Deployment Notes

## Work completed in this build

- Retained the React/Vite, Express/TypeScript, Prisma/PostgreSQL, Ollama, faster-whisper, and Piper architecture.
- Changed browser API requests to same-origin `/api/v1` so the client works behind both the local Vite proxy and the Vercel proxy rewrite.
- Added a Vite development proxy for local and Docker development.
- Added a Vercel Node proxy at `api/proxy/[...path].ts`; it forwards API requests, authorization, cookies, origin, and refresh `Set-Cookie` headers to `LINGUAAI_BACKEND_URL`.
- Added `vercel.json` with frontend build/output configuration and API rewrite.
- Added Caddy configuration for a persistent backend domain.
- Added a Cloudflare Quick Tunnel Caddy configuration for a temporary zero-cost pilot backend URL.
- Added `docker-compose.remote.yml` and `docker-compose.tunnel.yml` deployment overlays.
- Added an Express 4 async-route wrapper so rejected asynchronous route handlers are forwarded to the central error middleware.
- Enabled one trusted reverse-proxy hop in production for rate-limit/client-IP handling.
- Updated Dockerfiles to install from the monorepo root lockfile using npm workspaces.
- Hid the Gradio transcript output component; the transcript is passed internally to the parent application and is not displayed as a learner chat bubble.
- Added a clear microphone configuration error for production builds that do not have `VITE_VOICE_UI_URL` set.
- Added GitHub Actions checks for tests, type checking, Python syntax, and Compose configuration.
- Added deployment, architecture, MVP-scope, and build-notes documentation.

## Validation performed in this environment

Passed:

- `npm run typecheck` (client TypeScript, server TypeScript, and Vercel proxy TypeScript).
- `npm run build -w server`.
- Python syntax compilation for `tts/`.
- JSON parsing for package manifests and `vercel.json`.
- YAML parsing for all three Compose files.
- Vercel proxy smoke test: path mapping, cookie forwarding, JSON response, and `Set-Cookie` relay.
- Express async-route smoke test: rejected promise reached central error middleware.

Not completed:

- `npm ci` timed out because package registry access was unavailable.
- Prisma client generation could not download the Prisma engine binary.
- Vitest could not start because the available uploaded `node_modules` did not contain the Linux Rollup optional native binary; a clean `npm ci` on GitHub/Vercel should install the correct platform package.
- Client TypeScript compilation passed, but the Vite production bundle could not finish for the same missing Rollup native binary.
- Docker was not installed in the build environment, so Docker image builds, semantic Compose validation, container startup, database migrations, model pulls, and live browser/voice tests were not run.

Do not treat this build as runtime-certified until the GitHub CI workflow passes and the Docker deployment has been exercised on the target host.
