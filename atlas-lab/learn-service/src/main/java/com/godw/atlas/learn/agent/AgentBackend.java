package com.godw.atlas.learn.agent;

import java.util.Map;

/**
 * 模型适配接口。默认实现是本地模拟 Agent（规则 + 真实沙盘计算，无需外部密钥）；
 * 接入真实大模型时新增一个实现并保持输出结构不变即可。
 */
public interface AgentBackend {
    /** 后端标识，会写进每条 Agent 产出，供追溯 */
    String model();

    /**
     * 生成结构化产出：
     * headline, summary, points[{text,basis[{type,ref,label}]}], suggestion{params,expected} | null,
     * counterexamples[{title,text,checkHint,basis}], warnings[]
     */
    Map<String, Object> generate(AgentRequest req);
}
