FROM node:22-bookworm-slim

ENV NODE_ENV=production
WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Install from the monorepo lockfile so Docker builds are reproducible.
COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY client/package.json ./client/package.json
RUN npm ci --workspace=server --include-workspace-root=false --include=dev

COPY server ./server
WORKDIR /app/server
RUN npx prisma generate && npm run build

USER node
EXPOSE 4000
CMD ["sh", "-c", "npx prisma migrate deploy && npm start"]
