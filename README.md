# harmony

## Pre-requisites

**At time of writing:**

- Docker Desktop
  - v4.29.0 (145265)
- Node
  - v20.13.1
- NPM
  - v10.5.2
- NVM (Optional)
  - v1.1.10

## How to start developing

1. At your terminal, navigate to the root folder
2. Run `npm run install:all` to install all the necessary modules
3. Navigate to `./backend` and make a copy of `.env.example` and rename it to `.env`
4. At the root folder, run `npm run dev`

## Containerising

1. Ensure you have configured the env vars in `./backend/.env-deploy` correctly

2. Run `npm run build:docker` to create an image of the application build

3. Run `npm run prod` to start the container

4. Access the container via `localhost:8080`
