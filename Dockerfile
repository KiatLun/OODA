FROM node:lts-alpine AS builder
LABEL maintainer="STARLINE"

WORKDIR /usr/src/app

COPY shared ./shared
COPY backend ./backend
COPY package.json ./

# Build shared components
WORKDIR /usr/src/app/shared
RUN npm ci && npm run build

# Build the backend
WORKDIR /usr/src/app/backend
RUN npm ci && npm run build

FROM node:lts-alpine
WORKDIR /usr/src/app

COPY --from=builder /usr/src/app/backend ./backend
COPY --from=builder /usr/src/app/shared ./shared
COPY --from=builder /usr/src/app/package.json ./

# Replace env var with prod env var
COPY backend/.env-deploy ./backend/.env

EXPOSE 8080
CMD ["npm", "run", "start:prod", "--prefix", "backend"]
