# Everything OpenTen8 runs, in one image: the services, the web apps, and Caddy in front.
# `voice` as the command starts the LiveKit voice server instead.
FROM node:24-bookworm-slim AS base
RUN npm install --global pnpm@11.1.2
ENV CI=true
WORKDIR /repo

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @openten8/api --filter @openten8/auth --filter @openten8/bot \
      --filter @openten8/cdn --filter @openten8/integrations --filter @openten8/web build

# What the services load at run time, at the versions in the lockfile.
FROM base AS dependencies
COPY . .
RUN pnpm install --frozen-lockfile --prod --filter @openten8/api --filter @openten8/auth \
      --filter @openten8/bot --filter @openten8/cdn --filter @openten8/integrations

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install --yes --no-install-recommends ca-certificates \
      && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=caddy:2.11.9 /usr/bin/caddy /usr/local/bin/caddy
COPY --from=livekit/livekit-server:v1.14.1 /livekit-server /usr/local/bin/livekit-server
COPY --from=dependencies /repo ./
COPY --from=build /repo/apps/api/dist ./apps/api/dist
COPY --from=build /repo/apps/auth/dist ./apps/auth/dist
COPY --from=build /repo/apps/bot/dist ./apps/bot/dist
COPY --from=build /repo/apps/cdn/dist ./apps/cdn/dist
COPY --from=build /repo/apps/integrations/dist ./apps/integrations/dist
COPY --from=build /repo/apps/web/build ./apps/web/build
# Caddy keeps the HTTPS certificate here.
RUN mkdir /data && chown node:node /data
ENV NODE_ENV=production XDG_DATA_HOME=/data
USER node
ENTRYPOINT ["node", "docker/start.mjs"]
