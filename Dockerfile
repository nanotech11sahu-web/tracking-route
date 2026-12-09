# FieldTrack API + dashboard in one image.
# Build:  docker build -t fieldtrack .
# Run:    docker run --env-file .env -p 3100:3100 fieldtrack

FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/dashboard/package.json apps/dashboard/
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
ENV NODE_ENV=production PORT=3100
WORKDIR /app
COPY --from=build --chown=node:node /src/package.json ./
COPY --from=build --chown=node:node /src/node_modules ./node_modules
COPY --from=build --chown=node:node /src/packages/shared/package.json packages/shared/
COPY --from=build --chown=node:node /src/packages/shared/dist packages/shared/dist
COPY --from=build --chown=node:node /src/apps/api/package.json apps/api/
COPY --from=build --chown=node:node /src/apps/api/dist apps/api/dist
COPY --from=build --chown=node:node /src/apps/api/migrations apps/api/migrations
COPY --from=build --chown=node:node /src/apps/api/public apps/api/public
USER node
EXPOSE 3100
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/v1/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/api/dist/main.js"]
