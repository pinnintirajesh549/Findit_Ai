FROM node:22-alpine

WORKDIR /app

# Install production dependencies only using the lockfile
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Copy application source and static frontend assets
COPY src ./src
COPY public ./public

# Ensure runtime local-data directory exists and run as non-root user
RUN mkdir -p /app/local-data/uploads && chown -R node:node /app
USER node

ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080

CMD ["node", "src/server.js"]
