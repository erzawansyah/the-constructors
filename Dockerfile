# One image, two Compose services: the Next.js app (default command) and the
# pipeline worker (Compose overrides the command). Build context: repo root.
FROM node:26-bookworm-slim

# Repository root inside the image, so app-config/, src/agents/prompts/,
# catalog-seed/ and scripts/ resolve with their defaults.
WORKDIR /app

ENV NEXT_TELEMETRY_DISABLED=1

# Install with devDependencies: the worker runs tsx.
COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# Public values, inlined into the client bundle by next build. They are the
# only build args; no secret is passed at build time.
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
# V8 heap cap for next build only (not measured; keeps a 4 GB host under ~3 GB).
ARG BUILD_HEAP_MB=2560

# Variables are set for this one command, not with ENV, so they are not
# stored in the image config. The inlined values are in .next by design.
RUN test -n "$NEXT_PUBLIC_SUPABASE_URL" && test -n "$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY" \
    && NODE_OPTIONS="--max-old-space-size=${BUILD_HEAP_MB}" npx next build

ENV NODE_ENV=production

# Non-root: the node image's built-in user (uid 1000). Next writes .next/cache at runtime.
RUN chown -R node:node /app/.next
USER node

EXPOSE 3000
CMD ["node_modules/.bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
