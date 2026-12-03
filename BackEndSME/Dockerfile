# ─────────────────────────────────────────────────────────────────────────────
# Stage 1: builder — biên dịch TypeScript (src/ -> dist/)
# ─────────────────────────────────────────────────────────────────────────────
FROM node:20-alpine AS builder

WORKDIR /app

COPY package*.json tsconfig.json ./
RUN npm ci --ignore-scripts

COPY src ./src
RUN npm run build

# ─────────────────────────────────────────────────────────────────────────────
# Stage 2: production
# Base: node:20-alpine (slim, security-patched, ~50 MB)
# Aligned with FrontEndSME (node:20-alpine) and engines>=20 in package.json.
# ─────────────────────────────────────────────────────────────────────────────
FROM node:20-alpine

# Install dumb-init for proper signal handling (PID 1 problem)
RUN apk add --no-cache dumb-init

# Create a non-root user to run the app
RUN addgroup -S appgroup && adduser -S appuser -G appgroup

WORKDIR /app

# Copy dependency manifests first (layer-cache)
COPY package*.json ./

# Install production dependencies only
RUN npm ci --omit=dev --ignore-scripts

# Copy compiled JavaScript output from builder
COPY --from=builder /app/dist ./dist

# Transfer ownership to non-root user
RUN chown -R appuser:appgroup /app
USER appuser

# Document the port the app listens on.
# The actual value is controlled by the PORT environment variable (default 5000).
EXPOSE 5000

# Use dumb-init as PID 1 so SIGTERM is forwarded to the Node process
ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "dist/index.js"]
