package com.godw.atlas.learn.client;

import com.godw.atlas.core.AtlasProps;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Component;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 学习服务对工服数据字典的真实调用：挑战难度编码以字典为准。
 * 沿用当前请求的用户令牌访问工服，结果缓存 30 秒。
 */
@Component
public class DictClient {
    private static final List<String> FALLBACK = List.of("intro", "basic", "advanced");
    private final AtlasProps props;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
    private final ConcurrentHashMap<String, long[]> stamps = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, List<String>> cache = new ConcurrentHashMap<>();

    public DictClient(AtlasProps props) {
        this.props = props;
    }

    public List<String> codes(String type) {
        long[] stamp = stamps.computeIfAbsent(type, k -> new long[1]);
        if (System.currentTimeMillis() - stamp[0] < 30_000 && cache.containsKey(type)) return cache.get(type);
        try {
            HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(props.serviceUrl("common") + "/dicts/" + type))
                    .timeout(Duration.ofSeconds(5)).GET();
            if (RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes a) {
                HttpServletRequest req = a.getRequest();
                String auth = req.getHeader("Authorization");
                if (auth != null) b.header("Authorization", auth);
                String t = req.getHeader("X-Auth-Token");
                if (t != null) b.header("X-Auth-Token", t);
            }
            HttpResponse<String> r = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
            JsonNode data = com.godw.atlas.core.Json.node(r.body()).path("data").path("items");
            if (r.statusCode() == 200 && data.isArray() && !data.isEmpty()) {
                List<String> codes = new java.util.ArrayList<>();
                data.forEach(n -> codes.add(n.path("code").asText()));
                cache.put(type, List.copyOf(codes));
                stamp[0] = System.currentTimeMillis();
                return cache.get(type);
            }
        } catch (Exception ignored) {
            // 工服不可达时退回内置编码
        }
        return cache.getOrDefault(type, FALLBACK);
    }
}
