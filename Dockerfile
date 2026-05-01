# --- Stage 1: Build Environment ---
FROM node:18-slim AS builder
WORKDIR /usr/src/app

# Copy dependency manifests
COPY package*.json ./
COPY frontend/package*.json ./frontend/

# Install ALL dependencies (including dev deps for Vite/Build)
RUN npm install
RUN npm install --prefix frontend

# Copy all source files
COPY . .

# Build the production React frontend
RUN npm run build

# --- Stage 2: Production Runner ---
FROM node:18-slim
WORKDIR /usr/src/app

# Set production environment
ENV NODE_ENV=production

# Copy root manifest and install ONLY production dependencies
COPY package*.json ./
RUN npm install --omit=dev

# Copy the built frontend from stage 1
COPY --from=builder /usr/src/app/frontend/dist ./frontend/dist

# Copy the necessary backend source files
COPY server.js .
COPY backend ./backend
COPY public ./public
COPY .env.example .

# Expose ports: 3000 (HTTP/UI), 3001 (WebSocket)
EXPOSE 3000
EXPOSE 3001

# Start the application
CMD [ "node", "server.js" ]
