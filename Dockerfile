# syntax=docker/dockerfile:1
# ---------------------------------------------------------------------------
# AGSoft Play — production image
# Zero npm dependencies: the app is plain Node.js (node:http + node:crypto).
# Build:  docker build -t agsoft-app .
# Run:    docker run -d --name agsoft-app --env-file .env -p 127.0.0.1:3000:3000 \
#           -v agsoft_data:/app/data --restart unless-stopped agsoft-app
# ---------------------------------------------------------------------------
FROM node:22-alpine AS runtime

# Small init for correct signal handling; tini-style via docker init is optional.
# curl is only used by the HEALTHCHECK below (busybox wget would also work).
RUN apk add --no-cache curl tzdata \
 && addgroup -S -g 10001 agsoft \
 && adduser -S -u 10001 -G agsoft -h /app -s /sbin/nologin agsoft

WORKDIR /app

# Copy only what the server needs (see .dockerignore for what is excluded).
COPY package.json ./
COPY server ./server
COPY provider ./provider
COPY public ./public
COPY scripts ./scripts

# Data directory is owned by the non-root user and declared as a volume so
# data/store.json (players, balances, transactions, settings) survives rebuilds.
RUN mkdir -p /app/data && chown -R agsoft:agsoft /app
VOLUME ["/app/data"]

ENV NODE_ENV=production \
    PORT=3000 \
    TZ=Asia/Dhaka

USER agsoft
EXPOSE 3000

# Uses the app's own lightweight health endpoint; honours a custom PORT.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${PORT:-3000}/api/health" || exit 1

# server/index.js loads /app/.env if present, otherwise uses process env
# (docker compose passes env_file: .env into the container environment).
CMD ["node", "server/index.js"]
