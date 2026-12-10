# syntax=docker/dockerfile:1
# The backend's stand-in, until the NestJS API in backend/ serves the page's seven routes: the visualisation's mock
# API, answering from the bundled sample. It is the "backend" service of docker-compose.yml. BACKEND_CONTEXT and
# BACKEND_DOCKERFILE in .env put the real backend in its place; it must listen on 8080 too.
#
#   environment  PORT (8080), HOST (0.0.0.0)
#                DATA_DIR, a folder of CSV files, in place of the sample; or NEO4J_URI (with NEO4J_USERNAME,
#                NEO4J_PASSWORD and NEO4J_DATABASE) to read a Neo4j loaded with the reference graph model
FROM node:22-bookworm-slim
WORKDIR /app
# tsx and the Neo4j driver are among the visualisation's development tools, so this installs those too
COPY frontend/visualisation/package.json frontend/visualisation/package-lock.json ./
RUN npm ci --no-audit --no-fund && npm cache clean --force
COPY frontend/visualisation/tsconfig.json frontend/visualisation/sample-data.json ./
COPY frontend/visualisation/contract ./contract
COPY frontend/visualisation/mock-api ./mock-api
COPY frontend/visualisation/src ./src
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080
USER node
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/api/v1/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["./node_modules/.bin/tsx", "mock-api/server.ts"]
