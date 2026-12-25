# 业务前端微服务：构建静态包后，由 server.mjs（静态资源 + 指向网关的反向代理）提供服务。
# 整体构建：scripts/container.sh build（Apple container）或 docker compose build（Docker）
# 单独构建（在 atlas-lab 目录）：docker build -f deploy/docker/Frontend.Dockerfile -t atlas-lab/frontend:1.0.0 .
FROM node:20-alpine AS build
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm install --no-audit --no-fund
COPY frontend/ .
RUN npm run build

FROM node:20-alpine
WORKDIR /app
COPY frontend/server.mjs frontend/package.json ./
COPY --from=build /src/dist ./dist
# 容器里要监听 0.0.0.0 才能被端口映射访问到；网关地址默认指向网关容器（名字见 scripts/container.sh 与 docker-compose.yml）
ENV ATLAS_PORT=18180 ATLAS_BIND=0.0.0.0 ATLAS_GATEWAY_URL=http://atlas-gateway:18100
EXPOSE 18180
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:18180/healthz | grep -q '"ok":true' || exit 1
CMD ["node", "server.mjs"]
