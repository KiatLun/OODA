# OODA

Backend for a graph of military Entities, their Subordination and their Capabilities. Built with NestJS and Neo4j Community, accessed through Neogma. See [CONTEXT.md](CONTEXT.md) for the domain language and [docs/adr](docs/adr) for key decisions.

## Prerequisites

- Docker (with Docker Compose v2)
- Node 22 or later (Neogma's dependencies are ESM-only and need Node's `require(esm)` support)

## How to start developing

1. Run `npm run install:all` from the root folder.
2. Copy `backend/.env.example` to `backend/.env` and set a Neo4j password (at least 8 characters).
3. Run `npm run dev` from the root folder. This starts Neo4j in Docker and the backend in watch mode.

- API: http://localhost:8080/api
- Swagger docs: http://localhost:8080/api/docs
- Health check: http://localhost:8080/api/health
- Neo4j Browser: http://localhost:7474

The backend creates the uniqueness constraints for `Entity.entityId`, `Capability.capabilityId` and `CapabilityCategory.name` on startup.

## Tests

- `npm --prefix backend test` runs the unit tests.
- `npm --prefix backend run test:e2e` runs the integration tests against a real Neo4j. A throwaway Neo4j container is started automatically, so Docker must be running. To use a Neo4j that's already running instead, set `NEO4J_TEST_URL` (and optionally `NEO4J_TEST_USERNAME` and `NEO4J_TEST_PASSWORD`). The integration tests wipe that database.
- `npm test` from the root folder runs both.

## Containerising

1. Set the env vars in `backend/.env-deploy`, and replace the placeholder password.
2. Run `npm run build:docker` to build the `ooda-backend` image.
3. Run `npm run prod` to start the backend and Neo4j. The backend waits until Neo4j is healthy.
