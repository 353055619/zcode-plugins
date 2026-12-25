package com.godw.atlas.assess;

import com.fasterxml.jackson.databind.JsonNode;
import com.godw.atlas.core.AtlasProps;
import com.godw.atlas.core.Json;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Component;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

/** 读取工服的账号名录（学生姓名、班级），沿用当前请求的用户令牌。 */
@Component
public class DirectoryClient {
    private final AtlasProps props;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
    private Map<String, Map<String, Object>> cache;

    public DirectoryClient(AtlasProps props) {
        this.props = props;
    }

    public synchronized Map<String, Map<String, Object>> directory() {
        if (cache != null && System.currentTimeMillis() - loadedAt < 60_000) return cache;
        try {
            HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(props.serviceUrl("common") + "/users/directory")).timeout(Duration.ofSeconds(5)).GET();
            if (RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes a) {
                HttpServletRequest req = a.getRequest();
                if (req.getHeader("Authorization") != null) b.header("Authorization", req.getHeader("Authorization"));
                if (req.getHeader("X-Auth-Token") != null) b.header("X-Auth-Token", req.getHeader("X-Auth-Token"));
            }
            HttpResponse<String> r = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
            JsonNode data = Json.node(r.body()).path("data");
            Map<String, Map<String, Object>> m = new LinkedHashMap<>();
            if (data.isArray()) data.forEach(n -> m.put(n.path("id").asText(), Json.map(n)));
            if (!m.isEmpty()) {
                cache = m;
                loadedAt = System.currentTimeMillis();
            }
        } catch (Exception ignored) {
            // 工服不可达时沿用上次缓存
        }
        return cache == null ? Map.of() : cache;
    }

    private volatile long loadedAt;

    public String name(String userId) {
        Map<String, Object> u = directory().get(userId);
        return u == null ? null : String.valueOf(u.get("name"));
    }
}
