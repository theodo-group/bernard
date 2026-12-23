# The core's tools, on top of the image the Dockerfile beside it builds.
ARG BASE
FROM ${BASE}

USER root

ENV DISABLE_AUTOUPDATER=1

RUN set -eu; \
  arch="$(dpkg --print-architecture)"; \
  case "$arch" in \
    amd64) \
      gh=4c806978ffce1cec70853302a56d70ac6da4f19bae7adca4e1a8ab00633dd91d; \
      jq=b1c22172dd303f3be49e935aa56aa48a8b7a46e0bc838b4997d3bb451495870f ;; \
    arm64) \
      gh=ee32df2323c8847f5fac6cb6b4b69ca75828e9329a8f22f677021f7b3306ce63; \
      jq=8b85c817833814ddca00a144c33705546355afccf0cf39b188f3cdb48b852309 ;; \
    *) echo "no gh and jq pinned for $arch" >&2; exit 1 ;; \
  esac; \
  curl -fsSL -o /tmp/gh.tar.gz "https://github.com/cli/cli/releases/download/v2.103.3/gh_2.103.3_linux_$arch.tar.gz"; \
  echo "$gh  /tmp/gh.tar.gz" | sha256sum -c --quiet -; \
  tar -xzf /tmp/gh.tar.gz -C /tmp; \
  install -m 755 "/tmp/gh_2.103.3_linux_$arch/bin/gh" /usr/local/bin/gh; \
  curl -fsSL -o /tmp/jq "https://github.com/jqlang/jq/releases/download/jq-1.8.2/jq-linux-$arch"; \
  echo "$jq  /tmp/jq" | sha256sum -c --quiet -; \
  install -m 755 /tmp/jq /usr/local/bin/jq; \
  rm -rf /tmp/gh.tar.gz "/tmp/gh_2.103.3_linux_$arch" /tmp/jq; \
  gh --version; \
  jq --version

RUN npm install --global --silent @anthropic-ai/claude-code@2.1.312 \
  && npm cache clean --force \
  && claude --version
