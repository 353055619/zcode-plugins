package com.godw.atlas.core;

import com.fasterxml.jackson.databind.JsonNode;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;

/** 服务间真实 HTTP 调用（带内部口令与请求 ID 透传）。 */
public class RpcClient {
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    private final String internalToken;

    public RpcClient(String internalToken) {
        this.internalToken = internalToken;
    }

    public JsonNode get(String url) { return send("GET", url, null); }

    public JsonNode post(String url, Object body) { return send("POST", url, body); }

    public JsonNode put(String url, Object body) { return send("PUT", url, body); }

    public JsonNode send(String method, String url, Object body) {
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(30))
                .header("X-Internal-Token", internalToken)
                .header("Accept", "application/json");
        String rid = RequestIds.current();
        if (rid != null) b.header(RequestIds.HEADER, rid);
        if (body != null) {
            b.header("Content-Type", "application/json");
            b.method(method, HttpRequest.BodyPublishers.ofString(Json.str(body)));
        } else {
            b.method(method, HttpRequest.BodyPublishers.noBody());
        }
        HttpResponse<String> resp;
        try {
            resp = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
        } catch (Exception e) {
            throw ApiException.unavailable("依赖服务暂不可用：" + e.getClass().getSimpleName());
        }
        JsonNode node = null;
        try {
            node = Json.node(resp.body());
        } catch (Exception ignored) {
            // 下游可能返回非 JSON
        }
        int status = resp.statusCode();
        boolean ok = node != null && node.has("ok");
        if (status >= 400 || (ok && !node.path("ok").asBoolean())) {
            String msg = node == null ? ("HTTP " + status) : node.path("message").asText("HTTP " + status);
            throw new ApiException(status == 503 ? 503 : 502, "DOWNSTREAM_ERROR", msg);
        }
        if (node == null) return Json.obj();
        return ok ? (node.has("data") ? node.get("data") : node) : node;
    }

    public Map<String, Object> mapOf(JsonNode n) { return Json.map(n); }
}
