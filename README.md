# OODA

The DADR visualisation of an organisation's communication network: the page (`frontend/visualisation/`) and the API it reads (`backend/`, NestJS).

## Pre-requisites

- Docker Desktop
- Node 20.19 or later, and npm

## The stack

`docker-compose.yml` runs the two as containers: the page (`frontend`) and the API (`backend`). Until the backend serves the page's routes, a stand-in built from the root `Dockerfile` takes its place: the visualisation's mock API, answering from the bundled sample, a fictional organisation.

1. At the root folder, run `npm run stack` (`docker compose up -d --build`)

2. Open `localhost:8081`

The settings, such as the page's port, are in `.env.example`: copy it to `.env` to change them. `docker compose stop` stops the containers. For development, the backend answers on `127.0.0.1:3001`.

## Developing

1. Run `npm run install:all` at the root folder to install all the modules
2. Navigate to `./backend` and make a copy of `.env.example` and rename it to `.env`
3. At the root folder, run `npm run dev`: the backend on port 8080 and the page at `127.0.0.1:5173`, which passes `/api` on to the backend

To work on the page alone, with no backend or Docker, run `npm run dev:mock` in `frontend/visualisation/`.
