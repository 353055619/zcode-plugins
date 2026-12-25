package com.godw.atlas.gateway;

import com.godw.atlas.core.AtlasProps;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;

/** 探测各已知服务的 /actuator/health。 */
@Component
public class ServiceHealth {
    private final AtlasProps props;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();

    public ServiceHealth(AtlasProps props) {
        this.props = props;
    }

    public Map<String, Object> all() {
        Map<String, CompletableFuture<Map<String, Object>>> futures = new LinkedHashMap<>();
        for (String name : ProxyFilter.KNOWN_TARGETS) {
            String base = props.getServices().get(name);
            futures.put(name, CompletableFuture.supplyAsync(() -> probe(name, base)));
        }
        Map<String, Object> out = new LinkedHashMap<>();
        futures.forEach((k, f) -> out.put(k, f.join()));
        return out;
    }

    private Map<String, Object> probe(String name, String base) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("url", base);
        long start = System.nanoTime();
        try {
            HttpResponse<String> r = http.send(HttpRequest.newBuilder(URI.create(base + "/actuator/health")).timeout(Duration.ofSeconds(3)).GET().build(), HttpResponse.BodyHandlers.ofString());
            boolean up = r.statusCode() == 200 && r.body().contains("\"UP\"");
            m.put("status", up ? "UP" : "DOWN");
        } catch (Exception e) {
            m.put("status", "DOWN");
        }
        m.put("ms", (System.nanoTime() - start) / 1_000_000);
        return m;
    }
}
