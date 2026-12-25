package com.godw.atlas.assess;

import java.util.List;
import java.util.Map;

/** 起点诊断题库。题目用主题名词填充，每个维度至少一题。 */
final class QuestionBank {
    record Q(String id, String dim, String stem, List<String> options, int correct, String explain) {}

    private static final List<Q> BASE = List.of(
            new Q("q1", "framing", "「{name}」这个问题要成立，先得说清楚怎么衡量。下面哪一组最适合作为本挑战的核心指标？",
                    List.of("学生满意度问卷的均分", "每周{waste}的总量，以及{wait}的均值", "后勤员工的加班时长", "校园社交平台上关于{name}的讨论热度"),
                    1, "挑战目标本身就是围绕{waste}和{wait}两条线提的，其他指标说明不了问题是否解决。"),
            new Q("q2", "evidence", "研究员 Agent 告诉你：「最近一周{waste}主要集中在下午时段。」接下来最合理的做法是？",
                    List.of("直接写进假设，Agent 看过全部数据", "看它引用的是哪几天的数据，再在沙盘里复现一次", "让另外两个 Agent 投票表决", "立刻驳回，AI 说的话都不可信"),
                    1, "AI 的结论是线索，不是证据。先看依据、再亲自复现，才是可追溯的做法。"),
            new Q("q3", "tradeoff", "把{ratio}调低 10%，{waste}会立刻减少，但{unserved}的风险会上升。这说明了什么？",
                    List.of("说明这个参数不应该动", "两个目标之间存在权衡，要在约束之内找平衡点", "说明数据本身有问题", "说明应该把所有参数一起调低"),
                    1, "少准备就少剩余，但也更容易供不上——这正是本挑战要你处理的核心冲突。"),
            new Q("q4", "transfer", "你已经在常规周把方案调好了。周三上午突然通知：下午全校讲座，客流预计比平时多三成。最应该先做的是？",
                    List.of("维持原方案，常规周已经验证过了", "在沙盘里切到「{surge}」，用当前参数复跑一次，看哪条约束先被突破", "把所有参数都调到最大", "直接采用策略师给的新建议"),
                    1, "条件变了，先验证旧方案还成不成立，而不是凭直觉改或者换一份 AI 建议。"),
            new Q("q5", "evidence", "质疑者 Agent 给出一条反例，但你不太认同。更稳妥的处理是？",
                    List.of("立即驳回，理由写「我不认同」", "先按它给的验证方法跑一次沙盘，再根据结果决定采纳或驳回，并写明理由", "忽略这条反例，继续推进", "把反例原样转给研究员，让它替你判断"),
                    1, "对反例的裁决要基于你自己跑出来的证据，而且理由要能被别人复核。")
    );

    static List<Map<String, Object>> build(Map<String, Object> meta) {
        String name = str(meta.get("name")), waste = str(meta.get("wasteLabel")), wait = str(meta.get("waitLabel"));
        String unserved = str(meta.get("unservedLabel"));
        @SuppressWarnings("unchecked") Map<String, String> labels = (Map<String, String>) meta.get("paramLabels");
        String ratio = labels == null ? "备餐系数" : labels.getOrDefault("ratio", "备餐系数");
        @SuppressWarnings("unchecked") List<Map<String, Object>> scenarios = (List<Map<String, Object>>) meta.get("scenarios");
        String surge = scenarios != null && scenarios.size() > 1 ? String.valueOf(scenarios.get(1).get("name")) : "突发情境";
        List<Map<String, Object>> out = new java.util.ArrayList<>();
        for (Q q : BASE) {
            Map<String, Object> m = new java.util.LinkedHashMap<>();
            m.put("id", q.id());
            m.put("dim", q.dim());
            m.put("stem", fill(q.stem(), name, waste, wait, unserved, ratio, surge));
            m.put("options", q.options().stream().map(o -> fill(o, name, waste, wait, unserved, ratio, surge)).toList());
            m.put("correct", q.correct());
            m.put("explain", fill(q.explain(), name, waste, wait, unserved, ratio, surge));
            out.add(m);
        }
        return out;
    }

    private static String fill(String s, String name, String waste, String wait, String unserved, String ratio, String surge) {
        return s.replace("{name}", name).replace("{waste}", waste).replace("{wait}", wait).replace("{unserved}", unserved).replace("{ratio}", ratio).replace("{surge}", surge);
    }

    private static String str(Object o) { return o == null ? "" : String.valueOf(o); }

    private QuestionBank() {}
}
