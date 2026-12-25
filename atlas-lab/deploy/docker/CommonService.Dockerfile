# 工服：先构建自带的 Vue 管理界面并打进静态资源目录，再打 jar。
# 整体构建：scripts/container.sh build（Apple container）或 docker compose build（Docker）
# 单独构建（在 atlas-lab 目录）：docker build -f deploy/docker/CommonService.Dockerfile -t atlas-lab/common:1.0.0 .
FROM node:20-alpine AS admin
WORKDIR /admin
COPY admin-ui/package.json admin-ui/package-lock.json* ./
RUN npm install --no-audit --no-fund
COPY admin-ui/ .
# vite.config 里 outDir 指向 ../common-service/.../static/admin，这里先输出到临时目录再复制
RUN npx vite build --outDir /out/admin --emptyOutDir

FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /src
COPY pom.xml ./
COPY atlas-core/pom.xml atlas-core/
COPY common-service/pom.xml common-service/
COPY gateway/pom.xml gateway/
COPY learn-service/pom.xml learn-service/
COPY assess-service/pom.xml assess-service/
COPY atlas-core atlas-core
COPY common-service common-service
COPY --from=admin /out/admin common-service/src/main/resources/static/admin
# Maven 依赖放在构建缓存里，不进镜像；源码变了重建时不用重新下载
RUN --mount=type=cache,target=/root/.m2 \
    mvn -q -B -DskipTests -pl common-service -am package

FROM eclipse-temurin:21-jre
ENV ATLAS_DATA_DIR=/data
RUN mkdir -p /data
COPY --from=build /src/common-service/target/common-service-1.0.0.jar /app/app.jar
EXPOSE 18110
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=4 \
  CMD curl -fsS "http://127.0.0.1:${ATLAS_PORT}/actuator/health" | grep -q '"UP"' || exit 1
ENTRYPOINT ["java", "-XX:+UseSerialGC", "-Xms64m", "-Xmx320m", "-jar", "/app/app.jar"]
