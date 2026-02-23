FROM node:20-slim

# Install Claude Code CLI (required by @anthropic-ai/claude-agent-sdk)
RUN npm install -g @anthropic-ai/claude-code

# Disable telemetry in container environment
ENV DISABLE_TELEMETRY=true

# Claude Code refuses --dangerously-skip-permissions as root
USER node

WORKDIR /repo

# Dependencies are installed via the monorepo's node_modules (bind-mounted at runtime)
# No COPY needed — docker-compose mounts the monorepo root at /repo
