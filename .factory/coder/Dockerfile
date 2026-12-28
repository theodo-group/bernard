FROM node:24-trixie

# Warning: /home/node is a volume that outlives the image, and hides what the image puts there: the browsers go elsewhere.
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/playwright
ENV REQUIRE_CHROMIUM=1
ENV GITHUB_TRACKER_REPO=theodo-group/bernard
ENV GITHUB_TRACKER_PROJECT=theodo-group/10

# Warning: MongoDB publishes no arm64 build for Debian, so mongodb-memory-server's download fails with a 403 on an arm64 host: it takes the Ubuntu build, which runs on this image.
ENV MONGOMS_DISTRO=ubuntu-22.04
ENV MONGOMS_DOWNLOAD_DIR=/opt/mongodb

# Warning: the version must be pnpm-lock.yaml's Playwright, or Playwright finds no browser: pnpm check image-pins fails otherwise.
RUN apt-get update \
  && apt-get install -y --no-install-recommends tmux shellcheck \
  && npx -y playwright@1.65.1 install --with-deps chromium \
  && npm cache clean --force \
  && rm -rf /var/lib/apt/lists/*

# Warning: the version must be pnpm-lock.yaml's mongodb-memory-server, or the tests look for another mongod and cannot download it to /opt: pnpm check image-pins fails otherwise.
# Its install script downloads mongod, and exits 0 when it fails to: the last line fails the build instead.
RUN npm install --prefix /tmp/mongodb-memory-server mongodb-memory-server@11.4.0 \
  && rm -rf /tmp/mongodb-memory-server \
  && npm cache clean --force \
  && /opt/mongodb/mongod-* --version
