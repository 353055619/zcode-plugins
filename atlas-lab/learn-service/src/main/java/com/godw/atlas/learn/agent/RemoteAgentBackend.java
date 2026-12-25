package com.godw.atlas.learn.agent;

import com.fasterxml.jackson.databind.JsonNode;
import com.godw.atlas.core.ApiException;
import com.godw.atlas.core.Json;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;

/**
 * 远程模型适配（OpenAI 兼容的 /chat/completions）。需要配置
 * ATLAS_AGENT_BACKEND=remote、ATLAS_AGENT_REMOTE_URL、ATLAS_AGENT_API_KEY。
 * 本环境没有外部密钥，此实现未在验收中运行过；输出结构与本地模拟保持一致。
 */
@Configuration
@EnableConfigurationProperties(AgentConfig.class)
@Component
public class RemoteAgentBackend implements AgentBackend {
    private static final String SYSTEM = """
            你是高校实践学习工坊里的 AI 团队成员（研究员/质疑者/策略师）。你必须只依据给定的数据回答，\
            每条结论附上依据引用。严格输出 JSON 对象，字段：headline, summary, points[{text,basis[{type,ref,label}]}], \
            suggestion（对象或 null）, counterexamples[{title,text,checkHint,basis}], warnings[], confidence。""";

    private final AgentConfig cfg;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    public RemoteAgentBackend(AgentConfig cfg) {
        this.cfg = cfg;
    }

    @Override
    public String model() {
        return cfg.getRemoteModel() + "@remote";
    }

    @Override
    public Map<String, Object> generate(AgentRequest req) {
        Map<String, Object> body = Map.of(
                "model", cfg.getRemoteModel(),
                "temperature", 0.4,
                "response_format", Map.of("type", "json_object"),
                "messages", List.of(
                        Map.of("role", "system", "content", SYSTEM),
                        Map.of("role", "user", "content", prompt(req))));
        try {
            HttpRequest r = HttpRequest.newBuilder(URI.create(cfg.getRemoteUrl().replaceAll("/+$", "") + "/chat/completions"))
                    .timeout(Duration.ofSeconds(60))
                    .header("Content-Type", "application/json")
                    .header("Authorization", "Bearer " + cfg.getRemoteApiKey())
                    .POST(HttpRequest.BodyPublishers.ofString(Json.str(body)))
                    .build();
            HttpResponse<String> resp = http.send(r, HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() >= 400) throw new ApiException(502, "AGENT_REMOTE_ERROR", "远程模型返回 HTTP " + resp.statusCode());
            JsonNode content = Json.node(resp.body()).path("choices").path(0).path("message").path("content").asText().isBlank()
                    ? Json.node(resp.body()).path("choices").path(0).path("message").path("content")
                    : Json.node(Json.node(resp.body()).path("choices").path(0).path("message").path("content").asText());
            Map<String, Object> out = Json.map(content);
            out.putIfAbsent("points", List.of());
            out.putIfAbsent("counterexamples", List.of());
            out.putIfAbsent("warnings", List.of());
            out.putIfAbsent("confidence", 0.5);
            return out;
        } catch (ApiException e) {
            throw e;
        } catch (Exception e) {
            throw new ApiException(502, "AGENT_REMOTE_ERROR", "远程模型调用失败：" + e.getClass().getSimpleName());
        }
    }

    private static String prompt(AgentRequest req) {
        return "角色：" + req.agent() + "\n任务类型：" + req.taskType() + "\n主题：" + req.theme().name + "（" + req.theme().tagline + "）\n"
                + "业务名词：单位=" + req.theme().unit + "，浪费指标=" + req.theme().wasteLabel + "，排队指标=" + req.theme().waitLabel + "\n"
                + "合成数据事实：" + Json.str(req.theme().facts) + "\n"
                + "学生项目现状（JSON）：" + Json.str(req.context());
    }
}
