package com.godw.atlas.gateway;

import com.godw.atlas.core.AtlasProps;
import com.godw.atlas.core.Json;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

/** 定时从工服拉取路由表；版本号变化时整体替换。启动时先同步加载一次，失败则重试。 */
@Component
public class RouteRefresher {
    private static final Logger log = LoggerFactory.getLogger(RouteRefresher.class);
    private final RouteTable table;
    private final AtlasProps props;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();

    public RouteRefresher(RouteTable table, AtlasProps props) {
        this.table = table;
        this.props = props;
    }

    @PostConstruct
    void initialLoad() {
        for (int i = 0; i < 60; i++) {
            if (refresh()) return;
            try {
                Thread.sleep(1000);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            }
        }
        log.error("启动时未能从工服加载路由表，网关将以空路由运行并继续重试");
    }

    @Scheduled(fixedDelayString = "${atlas.gateway.refresh-ms:5000}")
    public void scheduled() {
        refresh();
    }

    /** 返回 true 表示本次成功联系到工服。 */
    public boolean refresh() {
        String url = props.serviceUrl("common") + "/internal/routes";
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(5))
                    .header("X-Internal-Token", props.getInternalToken())
                    .header("X-Request-Id", "gw-refresh-" + System.currentTimeMillis())
                    .GET().build();
            HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() != 200) {
                table.markAttempt("工服返回 HTTP " + resp.statusCode());
                return false;
            }
            JsonNode data = Json.node(resp.body()).path("data");
            long version = Long.parseLong(data.path("version").asText("0"));
            if (version == table.lastVersionSeen() && table.current().version() == version) {
                table.markAttempt(null);
                return true;
            }
            List<RouteTable.Rule> rules = new ArrayList<>();
            for (JsonNode r : data.path("routes")) {
                rules.add(new RouteTable.Rule(r.path("id").asText(), r.path("name").asText(), r.path("prefix").asText(),
                        r.path("targetService").asText(), r.path("stripPrefix").asBoolean(true), r.path("sortOrder").asInt(0)));
            }
            rules.sort((a, b) -> Integer.compare(b.prefix().length(), a.prefix().length()));
            table.replace(new RouteTable.Snapshot(version, System.currentTimeMillis(), List.copyOf(rules), "common-service"));
            table.markAttempt(null);
            log.info("路由表已加载：版本 {}，共 {} 条 -> {}", version, rules.size(), rules.stream().map(RouteTable.Rule::prefix).toList());
            return true;
        } catch (Exception e) {
            table.markAttempt("无法连接工服：" + e.getClass().getSimpleName());
            return false;
        }
    }
}
