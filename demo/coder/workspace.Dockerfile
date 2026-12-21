# The image every demo workspace runs: Node, pnpm, git, tmux, a Postgres client, Claude Code and GitHub Copilot CLI.
FROM node:24-trixie

RUN apt-get update \
  && apt-get install -y --no-install-recommends git curl ca-certificates jq ripgrep postgresql-client tmux \
  && rm -rf /var/lib/apt/lists/*

ARG PNPM_VERSION=11.24.0
ARG COPILOT_VERSION=1.0.103
ARG CLAUDE_CODE_VERSION=2.1.312
# Claude Code lives outside the home directory, which is a volume that outlives the image.
RUN npm install -g "pnpm@${PNPM_VERSION}" "@github/copilot@${COPILOT_VERSION}" "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" \
  && copilot --version && claude --version

RUN git config --system user.name "Bernard the taktician" \
  && git config --system user.email "factory@demo.local" \
  && git config --system safe.directory '*' \
  && git config --system init.defaultBranch main \
  && git config --system pull.rebase false

ENV DISABLE_AUTOUPDATER=1
USER node
WORKDIR /home/node
