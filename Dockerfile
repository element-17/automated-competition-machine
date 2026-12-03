FROM node:24-bookworm-slim AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    libreoffice-impress libreoffice-writer poppler-utils fonts-noto-cjk \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=builder /app/dist ./dist
COPY config ./config
COPY deploy ./deploy
RUN chmod +x /app/deploy/entrypoint.sh

# 可选安装 Playwright Chromium 及系统依赖：--build-arg WITH_BROWSER=1
ARG WITH_BROWSER=0
RUN if [ "$WITH_BROWSER" = "1" ]; then npx playwright install --with-deps chromium; fi

# 可选 Agent 运行时，例如 --build-arg AGENT_RUNTIMES="claude-code opencode"
ARG AGENT_RUNTIMES=""
ENV COMPETE_RUNTIME_DIR=/app/runtimes
RUN for r in $AGENT_RUNTIMES; do node dist/cli.js runtime-install "$r"; done

RUN mkdir -p /data /app/runtimes && chown -R node:node /app /data
USER node
ENV COMPETE_DATA_DIR=/data
VOLUME ["/data"]
ENTRYPOINT ["/app/deploy/entrypoint.sh"]
