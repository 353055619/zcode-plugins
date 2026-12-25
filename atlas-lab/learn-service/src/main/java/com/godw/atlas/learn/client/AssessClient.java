package com.godw.atlas.learn.client;

import com.godw.atlas.core.ApiException;
import com.godw.atlas.core.AtlasProps;
import com.godw.atlas.core.RpcClient;
import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.stereotype.Component;

/** 学习服务对评估服务的真实跨服务调用。 */
@Component
public class AssessClient {
    private final RpcClient rpc;
    private final AtlasProps props;

    public AssessClient(RpcClient rpc, AtlasProps props) {
        this.rpc = rpc;
        this.props = props;
    }

    private String base() {
        return props.serviceUrl("assess");
    }

    /** AI 使用边界 + 答辩状态。评估服务不可达时明确报错，而不是放行。 */
    public JsonNode policy(String challengeId, String projectId) {
        try {
            return rpc.get(base() + "/internal/ai-policy?challengeId=" + challengeId + "&projectId=" + projectId);
        } catch (ApiException e) {
            throw ApiException.unavailable("评估服务暂不可用，无法核对 AI 使用边界，请稍后再试");
        }
    }

    public JsonNode rubric(String rubricId) {
        try {
            return rpc.get(base() + "/internal/rubrics/" + rubricId);
        } catch (ApiException e) {
            throw new ApiException(e.status() == 404 ? 404 : 503, "RUBRIC_UNAVAILABLE",
                    e.status() == 404 ? "评价量规不存在，请先在评估服务中创建" : "评估服务暂不可用，无法核对评价量规");
        }
    }

    public JsonNode createDiagnostic(Object body) {
        try {
            return rpc.post(base() + "/internal/diagnostics", body);
        } catch (ApiException e) {
            throw ApiException.unavailable("评估服务暂不可用，起点诊断没有生成，请稍后重试");
        }
    }
}
