# syntax=docker/dockerfile:1
# The visualisation as one small image: the page, built once and served by nginx, with /api passed on to the NestJS
# backend on the same origin. Its settings come from the environment when the container starts (docker/40-oa-config.sh
# and docker/18-oa-backend.envsh), so the same image runs anywhere.
#
# In a compose file it is the "frontend" service, in front of the backend. On its own:
#   docker build -t oa/frontend .
#   docker run --rm -p 8081:80 -e BACKEND_URL=http://host.docker.internal:8080 oa/frontend
#   then open http://localhost:8081

# the dependencies (the build tools' Linux binaries are in package-lock.json for x64, glibc)
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# the page, type-checked and built into dist/
FROM deps AS build
COPY . .
RUN npm run build

# the page, served: the image's default target
FROM nginx:stable-alpine AS web
ENV BACKEND_URL=http://backend:8080 \
\
    API_BASE_URL=/api/v1 \
    REQUEST_TIMEOUT_MS=30000 \
    API_CREDENTIALS=same-origin \
    AUTH_TOKEN_STORAGE_KEY= \
    SIGN_IN_URL=
COPY docker/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY docker/18-oa-backend.envsh docker/40-oa-config.sh /docker-entrypoint.d/
# files edited on Windows may have CRLF line ends, which sh cannot run
RUN sed -i 's/\r$//' /etc/nginx/templates/default.conf.template /docker-entrypoint.d/18-oa-backend.envsh /docker-entrypoint.d/40-oa-config.sh \
 && chmod +x /docker-entrypoint.d/18-oa-backend.envsh /docker-entrypoint.d/40-oa-config.sh
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s CMD wget -q --spider http://127.0.0.1/ || exit 1
