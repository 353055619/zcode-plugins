package com.godw.atlas.learn.agent;

import com.godw.atlas.learn.theme.Theme;

import java.util.Map;

/** 交给 Agent 的一次委托：角色、任务类型、主题上下文与学生的项目现状。 */
public record AgentRequest(String agent, String taskType, Theme theme, Map<String, Object> context) {}
