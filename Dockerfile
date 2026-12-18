FROM node:22-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM dependencies AS build
COPY index.html tsconfig.json tsconfig.node.json vite.config.ts ./
COPY src ./src
COPY public ./public
COPY agent/deep-analysis-sdk.js ./agent/deep-analysis-sdk.js
COPY agent/bootstrap.sample.json ./agent/bootstrap.sample.json
COPY server ./server
COPY shared ./shared
ARG VITE_HARNESS_AGENT_MODE=http
ARG VITE_HARNESS_AGENT_ENDPOINT=/api/harness/agent/chat
RUN npm exec -- vue-tsc --noEmit -p tsconfig.json \
    && npm exec -- vite build --configLoader runner \
    && npm exec -- vite build --configLoader runner --ssr server/index.ts --outDir build/server

FROM dependencies AS production-dependencies
RUN npm prune --omit=dev

FROM node:22-bookworm-slim AS api
WORKDIR /app
ENV NODE_ENV=production \
    HARNESS_API_HOST=0.0.0.0 \
    HARNESS_API_PORT=3001
COPY package.json ./
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=build /app/build/server ./server
RUN mkdir -p /app/data /app/src/assets && chown node:node /app/data
USER node
EXPOSE 3001
CMD ["node", "server/index.js"]

FROM nginx:1.28-alpine AS web
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
