package com.godw.atlas.assess;

import com.fasterxml.jackson.databind.JsonNode;
import com.godw.atlas.core.ApiException;
import com.godw.atlas.core.AtlasProps;
import com.godw.atlas.core.RpcClient;
import org.springframework.stereotype.Component;

/** 评估服务对学习服务的真实跨服务调用。 */
@Component
public class LearnClient {
    private final RpcClient rpc;
    private final AtlasProps props;

    public LearnClient(RpcClient rpc, AtlasProps props) {
        this.rpc = rpc;
        this.props = props;
    }

    private String base() {
        return props.serviceUrl("learn");
    }

    public JsonNode project(String projectId) {
        try {
            return rpc.get(base() + "/internal/projects/" + projectId);
        } catch (ApiException e) {
            if (e.status() == 404) throw ApiException.notFound("项目不存在");
            throw ApiException.unavailable("学习服务暂不可用，无法读取项目");
        }
    }

    public JsonNode projectsOf(String studentId) {
        try {
            return rpc.get(base() + "/internal/projects?studentId=" + studentId);
        } catch (ApiException e) {
            throw ApiException.unavailable("学习服务暂不可用，无法读取项目列表");
        }
    }

    public JsonNode allProjects() {
        try {
            return rpc.get(base() + "/internal/projects");
        } catch (ApiException e) {
            throw ApiException.unavailable("学习服务暂不可用，无法读取项目列表");
        }
    }

    public JsonNode decisionsOf(String projectId) {
        try {
            return rpc.get(base() + "/internal/projects/" + projectId + "/decisions");
        } catch (ApiException e) {
            throw ApiException.unavailable("学习服务暂不可用，无法读取决策记录");
        }
    }

    /** 增量拉取全部学生的关键判断（供误区识别）。 */
    public JsonNode allDecisions(Long since) {
        try {
            return rpc.get(base() + "/internal/decisions" + (since == null ? "" : "?since=" + since));
        } catch (ApiException e) {
            throw ApiException.unavailable("学习服务暂不可用，无法同步关键判断");
        }
    }

    public JsonNode plan(String planId) {
        try {
            return rpc.get(base() + "/internal/plans/" + planId);
        } catch (ApiException e) {
            if (e.status() == 404) throw ApiException.notFound("方案版本不存在");
            throw ApiException.unavailable("学习服务暂不可用，无法读取方案");
        }
    }

    public JsonNode timeline(String projectId) {
        try {
            return rpc.get(base() + "/internal/projects/" + projectId + "/timeline");
        } catch (ApiException e) {
            throw ApiException.unavailable("学习服务暂不可用，无法读取过程记录");
        }
    }

    public JsonNode challenges() {
        try {
            return rpc.get(base() + "/internal/challenges?status=published");
        } catch (ApiException e) {
            throw ApiException.unavailable("学习服务暂不可用，无法读取挑战列表");
        }
    }

    public void setProjectStatus(String projectId, String status, String note) {
        try {
            rpc.post(base() + "/internal/projects/" + projectId + "/status", java.util.Map.of("status", status, "note", note == null ? "" : note));
        } catch (ApiException e) {
            throw ApiException.unavailable("学习服务暂不可用，项目阶段没有更新，请稍后重试");
        }
    }

    public JsonNode createTask(JsonNode body) {
        try {
            return rpc.post(base() + "/internal/tasks", body);
        } catch (ApiException e) {
            throw ApiException.unavailable("学习服务暂不可用，任务没有生成，请稍后重试");
        }
    }

    public void doneTask(String learnTaskId) {
        if (learnTaskId == null) return;
        try {
            rpc.post(base() + "/internal/tasks/" + learnTaskId + "/done", java.util.Map.of());
        } catch (ApiException e) {
            throw ApiException.unavailable("学习服务暂不可用，任务状态没有更新，请稍后重试");
        }
    }
}
