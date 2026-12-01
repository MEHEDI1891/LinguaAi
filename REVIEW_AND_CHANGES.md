# LinguaAI repository review and rebuild notes

## Review findings

1. The uploaded archive contained multiple overlapping implementations (`client/server` and unused `frontend/backend/ai-services`) that could mislead contributors about which stack actually runs. The active Compose stack uses `client`, `server`, and `tts`; unused scaffolds were removed from this cleaned package.
2. The configured model is standardized as the official `llama3.2:3b` Ollama tag across Compose, server defaults, setup script, tests, and deployment documentation. The requested `llama3.2:7b` tag does not exist in Ollama's official Llama 3.2 catalog.
3. The LLM context was 8,192 tokens and generation 512 tokens. It is now capped at 2,048 and 256 with two inference threads to reduce memory pressure.
4. Whisper defaulted to `base`; the local pilot now defaults to `tiny`.
5. Voice messages were appended to the visible conversation as user bubbles. Voice messages are now filtered from visible chat rendering while remaining stored with `inputType=voice` for context.
6. The identity requirement was not enforced by the backend. An identity intent now returns the approved LinguaAI creator response without calling the LLM, and the system prompt carries the same identity instruction.
7. PostgreSQL and API ports were exposed on all interfaces. Their host bindings now use loopback for the local development setup.
8. The original README did not clearly distinguish completed features from roadmap placeholders. The revised README documents the actual active stack and unfinished analytics/recommendation features.
9. The archive included `.env` files and `.git` history. The rebuilt package excludes secrets, Git internals, dependency folders, build outputs, and nested archives; `.gitignore` now excludes local env files.
10. The original Piper TTS/torch speech image was unnecessarily heavyweight for an 8 GB CPU-only target. It was replaced with Piper TTS (ONNX CPU voices) while retaining faster-whisper for STT. The speech service downloads a small starter voice catalogue to a persistent volume and degrades gracefully when downloads fail.

## Files changed

- `docker-compose.yml`: Llama 3.2 3B default, Whisper tiny default, loopback host bindings, conservative service memory/CPU limits, model pulled by the one-shot initializer.
- `.env.example`, `server/.env.example`: consistent model and Whisper defaults; non-production example DB password clearly marked.
- `server/src/env.ts`: Llama 3.2 3B default.
- `server/src/services/ai.service.ts`: 2K context/256 output limits, CPU thread limit, identity prompt and backend identity intent response.
- `tts/`: replaced heavyweight Qwen3-TTS with Piper TTS, added a voice download bootstrap, retained faster-whisper STT, and limited voice model loading to one at a time.
- `server/src/services/ai.service.test.ts`: model expectation updated and identity bypass test added.
- `client/src/api.ts`: message input type includes `inputType`.
- `client/src/App.tsx`: voice transcripts no longer render as chat bubbles; labels updated.
- `scripts/setup.ps1`: model default aligned to Llama 3.2 3B.
- `README.md`: rewritten installation, Docker, model download, ports, troubleshooting, security, and feature-status guidance.
- `.gitignore`: secrets and generated files excluded.

## Docker installation

```bash
cp .env.example .env
cp server/.env.example server/.env
cp client/.env.example client/.env
docker compose config
docker compose up -d --build
docker compose exec ollama ollama pull llama3.2:3b
docker compose exec ollama ollama list
```

## Validation limits

The archive was statically inspected. Docker is not installed/available in the review environment, so image builds, Compose startup, database migration execution, live model pull, browser tests, and end-to-end voice inference could not be run here. `npm ci` also timed out in this environment before dependencies could be fully installed; consequently a successful TypeScript build/test result cannot be claimed. Run the commands above on the GitHub checkout with Docker Desktop/Engine to complete runtime verification.
