# 多阶段构建某个 Java 后端服务（网关 / 学习 / 评估）。
# 整体构建：scripts/container.sh build（Apple container）或 docker compose build（Docker）
# 单独构建（在 atlas-lab 目录）：docker build -f deploy/docker/JavaService.Dockerfile --build-arg SERVICE=gateway -t atlas-lab/gateway:1.0.0 .
# 工服自带管理界面，请用 CommonService.Dockerfile。
FROM maven:3.9-eclipse-temurin-21 AS build
ARG SERVICE
WORKDIR /src

# 先放各模块的 pom，依赖层可以缓存
COPY pom.xml ./
COPY atlas-core/pom.xml atlas-core/
COPY common-service/pom.xml common-service/
COPY gateway/pom.xml gateway/
COPY learn-service/pom.xml learn-service/
COPY assess-service/pom.xml assess-service/
COPY atlas-core atlas-core
COPY ${SERVICE} ${SERVICE}
# Maven 依赖放在构建缓存里，不进镜像；源码变了重建时不用重新下载
RUN --mount=type=cache,target=/root/.m2 \
    mvn -q -B -DskipTests -pl ${SERVICE} -am package

FROM eclipse-temurin:21-jre
ARG SERVICE
ENV ATLAS_DATA_DIR=/data
RUN mkdir -p /data
COPY --from=build /src/${SERVICE}/target/${SERVICE}-1.0.0.jar /app/app.jar
# 端口由 ATLAS_PORT 指定（与 compose 一致），容器内监听 0.0.0.0
EXPOSE 18100 18110 18120 18130
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=4 \
  CMD curl -fsS "http://127.0.0.1:${ATLAS_PORT}/actuator/health" | grep -q '"UP"' || exit 1
ENTRYPOINT ["java", "-XX:+UseSerialGC", "-Xms64m", "-Xmx320m", "-jar", "/app/app.jar"]
