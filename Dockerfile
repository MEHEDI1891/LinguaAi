FROM node:lts-alpine AS build

ENV NODE_ENV=production
WORKDIR /usr/src/app

COPY package.json package-lock.json ./
COPY client/package.json ./client/package.json
RUN npm ci --workspace=client --include-workspace-root=false --include=dev

COPY client ./client
RUN npm run build -w client

FROM node:lts-alpine

ENV NODE_ENV=production
WORKDIR /usr/src/app

COPY --from=build /usr/src/app/package.json /usr/src/app/package-lock.json ./
COPY --from=build /usr/src/app/client/package.json ./client/package.json
COPY --from=build /usr/src/app/client/dist ./client/dist
COPY --from=build /usr/src/app/node_modules ./node_modules

RUN chown -R node:node /usr/src/app
USER node
EXPOSE 4173
CMD ["npm", "run", "preview", "-w", "client", "--", "--host", "0.0.0.0", "--strictPort"]
