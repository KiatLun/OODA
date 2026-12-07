FROM node:lts-alpine AS node-modules-builder
LABEL maintainer="STARLINE"

WORKDIR /usr/src/app

# Copy project files into the build container
COPY shared ./shared
COPY backend ./backend
COPY frontend ./frontend
COPY package.json ./

# Build shared components
WORKDIR /usr/src/app/shared
RUN npm ci && npm run build

# Build the frontend
WORKDIR /usr/src/app/frontend
RUN npm ci && npm run build

# Build the backend
WORKDIR /usr/src/app/backend
RUN npm ci && npm run build

FROM node:lts-alpine
WORKDIR /usr/src/app

COPY --from=node-modules-builder /usr/src/app/backend ./backend
COPY --from=node-modules-builder /usr/src/app/frontend/dist ./frontend/dist
COPY --from=node-modules-builder /usr/src/app/shared ./shared
COPY --from=node-modules-builder /usr/src/app/package.json ./

# Replace env var with prod env var
COPY backend/.env-deploy ./backend/.env

EXPOSE 8080
CMD ["npm", "run", "start"]