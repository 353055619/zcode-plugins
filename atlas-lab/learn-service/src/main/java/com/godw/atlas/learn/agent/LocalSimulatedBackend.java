package com.godw.atlas.learn.agent;

import com.godw.atlas.core.ApiException;
import com.godw.atlas.learn.sim.Params;
import com.godw.atlas.learn.sim.Simulator;
import com.godw.atlas.learn.theme.Theme;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 本地模拟 Agent：不调用任何外部模型。结论全部来自对合成数据的统计和真实的沙盘对照实验，
 * 每条结论都带 basis（依据引用），学生可以在沙盘里复现。
 *
 * 设计上的刻意安排：策略师只在常规周数据上寻优，所以它的建议在常规周很漂亮，
 * 却没有见过突发客流——学生需要用质疑者的反例和沙盘证据来纠偏。
 */
@Component
public class LocalSimulatedBackend implements AgentBackend {

    private static final String[] SURGE_WORDS = {"突发", "高峰", "激增", "寒潮", "考试周", "检修", "意外", "临时"};

    @Override
    public String model() {
        return "local-simulated@1.0";
    }

    @Override
    public Map<String, Object> generate(AgentRequest req) {
        return switch (req.agent()) {
            case "researcher" -> researcher(req);
            case "questioner" -> questioner(req);
            case "strategist" -> strategist(req);
            default -> throw ApiException.badRequest("未知的 Agent 角色");
        };
    }

    // ---------------- 研究员：基于数据做对照实验 ----------------
    private Map<String, Object> researcher(AgentRequest req) {
        Theme th = req.theme();
        Map<String, Object> ctx = req.context();
        Map<String, Object> hyp = map(ctx.get("hypothesis"));
        String text = hyp == null ? "" : (str(hyp.get("text")) + " " + str(hyp.get("metric"))).toLowerCase();
        Map<String, Object> base = th.baseline();
        List<Map<String, Object>> points = new ArrayList<>();
        List<String> warnings = new ArrayList<>();

        Map<String, Object> peak = peakSlot(th);
        points.add(point("客流结构：" + peak.get("slot") + " 是全天高峰，日均 " + peak.get("avgPerDay") + " 人次，占全天的 "
                        + Math.round(num(peak.get("share")) * 100) + "%；" + th.dayLabels[maxIndex(th.dayFactor)] + " 是一周里最高的一天。",
                basis("dataset", th.code + ".demand", "近 4 周客流合成数据")));

        Map<String, Double> wasteBySlot = new LinkedHashMap<>();
        for (Map<String, Object> s : listOf(base.get("slots"))) {
            wasteBySlot.merge(str(s.get("slot")), num(s.get("leftover")), Double::sum);
        }
        String topSlot = null;
        double top = -1, total = 0;
        for (Map.Entry<String, Double> e : wasteBySlot.entrySet()) {
            total += e.getValue();
            if (e.getValue() > top) { top = e.getValue(); topSlot = e.getKey(); }
        }
        points.add(point("现状的" + th.wasteLabel + "每周约 " + Math.round(num(base.get("waste"))) + " " + th.unit + "，"
                        + topSlot + " 一个时段就占了 " + Math.round(top / Math.max(1, total) * 100) + "%。",
                basis("run", "baseline-normal", "现状方案 · 常规周模拟")));

        Params now = currentParams(ctx, th);
        Map<String, Object> r0 = metrics(th, now, "normal");

        Params exp1 = now.merge(Map.of("forecast", now.forecast().equals("rolling") ? "realtime" : "rolling"));
        Map<String, Object> r1 = metrics(th, exp1, "normal");
        points.add(point("对照实验：只把" + th.labels.get("forecast").label() + "从「" + optionLabel(th, "forecast", now.forecast())
                        + "」改成「" + optionLabel(th, "forecast", exp1.forecast()) + "」，常规周" + th.wasteLabel + "预计从 " + r0.get("waste")
                        + " " + th.unit + " 变为 " + r1.get("waste") + " " + th.unit + "，" + th.waitLabel + "从 "
                        + r0.get("avgWaitMin") + " 分钟变为 " + r1.get("avgWaitMin") + " 分钟。",
                basis("run", "experiment-forecast", "沙盘对照实验（常规周）")));

        Params exp2 = now.merge(Map.of("ratio", Math.max(0.70, round2(now.ratio() - 0.06))));
        Map<String, Object> r2 = metrics(th, exp2, "normal");
        points.add(point("对照实验：" + th.labels.get("ratio").label() + "从 " + now.ratio() + " 下调到 " + exp2.ratio() + "，常规周" + th.wasteLabel
                        + "减少约 " + Math.round(num(r0.get("waste")) - num(r2.get("waste"))) + " " + th.unit + "，但" + th.unservedLabel
                        + "占比会从 " + r0.get("unservedPct") + "% 升到 " + r2.get("unservedPct") + "%。",
                basis("run", "experiment-ratio", "沙盘对照实验（常规周）")));

        Map<String, Object> spike = fact(th, "spike");
        boolean mentionsSurge = containsAny(text, SURGE_WORDS);
        points.add(point("数据里有一次突发记录——" + spike.get("title") + "：" + spike.get("detail") + "。你的假设"
                        + (mentionsSurge ? "提到了这种情况，建议专门在对应情境里验证。" : "没有提到这种情况。"),
                basis("dataset-fact", str(spike.get("key")), str(spike.get("title")))));
        if (!mentionsSurge) warnings.add("假设没有考虑突发情况，按平均值得到的结论在高峰日可能不成立");

        if (hyp != null && !text.matches(".*\\d.*")) {
            points.add(point("这条假设里没有数字。没有可度量的指标，沙盘跑多少次都判断不了它成不成立。建议补一个目标值，例如“"
                    + th.wasteLabel + "减少 " + (int) th.wasteTargetPct + "%”。", basis("hypothesis", str(hyp.get("id")), "你的假设")));
            warnings.add("假设缺少量化指标");
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("headline", "我基于近 4 周数据做了 2 组对照实验，有 " + points.size() + " 条发现");
        out.put("summary", mentionsSurge
                ? "假设方向清楚，也提到了高峰情况。下面的数据可以帮助你把假设写成可验证的版本。"
                : "假设有方向，但目前只覆盖了常规情况。数据里有一次明显的突发，建议把它纳入验证范围。");
        out.put("points", points);
        out.put("suggestion", null);
        out.put("counterexamples", List.of());
        out.put("warnings", warnings);
        out.put("confidence", 0.78);
        return out;
    }

    // ---------------- 质疑者：找反例，并给出验证方法 ----------------
    private Map<String, Object> questioner(AgentRequest req) {
        Theme th = req.theme();
        Map<String, Object> ctx = req.context();
        Map<String, Object> hyp = map(ctx.get("hypothesis"));
        Map<String, Object> plan = map(ctx.get("plan"));
        List<Map<String, Object>> runs = listOf(ctx.get("runs"));
        String text = hyp == null ? "" : (str(hyp.get("text")) + " " + str(hyp.get("metric"))).toLowerCase();
        List<Map<String, Object>> ces = new ArrayList<>();
        Map<String, Object> spike = fact(th, "spike");
        Map<String, Object> over = fact(th, "overprep");
        String surgeName = th.scenarios.get(1).name();

        if (plan != null) {
            Params p = Params.fromMap(map(plan.get("params")));
            if (!p.forecast().equals("realtime")) {
                ces.add(ce("方案不会对突发做出反应",
                        "方案用「" + optionLabel(th, "forecast", p.forecast()) + "」预测需求。" + spike.get("title") + "（" + spike.get("detail") + "）这种日子预测看不到，供给会按平常准备。",
                        "在沙盘里切到「" + surgeName + "」跑一次，看" + th.unservedLabel + "和" + th.waitLabel,
                        basis("dataset-fact", str(spike.get("key")), str(spike.get("title")))));
            }
            if (p.surgeReserve() < 0.10) {
                ces.add(ce("没有任何机动余量",
                        th.labels.get("surgeReserve").label() + "为 " + p.surgeReserve() + "。预测一旦失手，现场只能看着售罄，" + th.unservedLabel + "会直接上升。",
                        "试着加上 15–25% 的" + th.labels.get("surgeReserve").label() + "，对比" + surgeName + "的结果",
                        basis("param", "surgeReserve", th.labels.get("surgeReserve").label())));
            }
            if (p.buffer() < 0.03) {
                ces.add(ce("零缓冲意味着零容错",
                        "安全缓冲只有 " + p.buffer() + "。近 7 天的滚动预测本身有 ±6% 的误差，这点误差会全部变成" + th.unservedLabel + "。",
                        "看常规周结果里的" + th.unservedLabel + "占比，再对比缓冲 5% 的版本",
                        basis("dataset", th.code + ".noise", "近 7 天滚动预测误差")));
            }
            if (p.serviceInvest() < 0.05) {
                ces.add(ce("排队余量很薄",
                        "服务投入为 0。现状" + th.waitLabel + "就有 " + round1(num(th.baseline().get("avgWait"))) + " 分钟，高峰日只要供给稍有波动，队伍就会更长。",
                        "在" + surgeName + "下看" + th.waitLabel + "是否仍不高于现状",
                        basis("run", "baseline-normal", "现状方案 · 常规周模拟")));
            }
            if (p.simplify() > 0.30) {
                ces.add(ce("精简已经贴近红线",
                        "精简比例 " + p.simplify() + "。超过 35% 满意度会跌破 80%，这是评分里最容易丢分的一条。",
                        "运行后看约束里的「满意度 ≥ 80%」",
                        basis("constraint", "experience", "满意度约束")));
            }
            if (!runs.isEmpty()) {
                List<String> ran = runs.stream().map(r -> str(r.get("scenario"))).distinct().toList();
                List<String> missing = th.scenarios.stream().map(s -> s.code()).filter(c -> !ran.contains(c))
                        .map(c -> th.scenario(c).name()).toList();
                if (!missing.isEmpty()) {
                    ces.add(ce("还有情境没验证过",
                            "你只在 " + String.join("、", ran.stream().map(c -> th.scenario(c).name()).toList()) + " 里跑过方案，「"
                                    + String.join("、", missing) + "」还是空白。没跑过不等于没问题。",
                            "把剩下的情境各跑一次，再决定是否采纳",
                            basis("runs", String.join(",", ran), "你的沙盘记录")));
                }
            }
        }

        if (hyp != null) {
            boolean mentionsSurge = containsAny(text, SURGE_WORDS);
            boolean mentionsWait = containsAny(text, "排队", "等候", "等待", "等位", "等水");
            boolean mentionsCost = containsAny(text, "成本", "预算", "费用", "花钱", "省钱");
            if (!mentionsSurge || text.contains("平均")) {
                ces.add(ce("平均数掩盖了峰值日",
                        "你的假设按常规情况推算。数据里" + spike.get("title") + "：" + spike.get("detail") + " 那一天，按你的假设准备会怎样？",
                        "在沙盘切到「" + surgeName + "」跑一次，看" + th.unservedLabel + "和" + th.waitLabel,
                        basis("dataset-fact", str(spike.get("key")), str(spike.get("title")))));
            }
            if (!mentionsWait) {
                ces.add(ce("少剩不等于少排",
                        "你只盯住了" + th.wasteLabel + "。如果靠少准备来实现，" + peakSlot(th).get("slot") + " 的高峰一旦售罄，排队会先变长——这条约束怎么守？",
                        "看运行结果里的「" + th.waitLabel + "」和「" + th.unservedLabel + "」",
                        basis("dataset", th.code + ".demand", "近 4 周客流合成数据")));
            }
            if (mentionsCost) {
                ces.add(ce("省下的钱会落在谁身上",
                        "现状每周人工等固定成本约 ¥" + Math.round(num(th.baseline().get("laborCost"))) + "。削减成本最直接的是减人工、关窗口，但排队会随之变长，直接撞上第二条约束。",
                        "比较不同" + th.labels.get("serviceInvest").label() + "下的" + th.waitLabel,
                        basis("run", "baseline-normal", "现状方案 · 常规周模拟")));
            }
            if (!text.matches(".*\\d.*")) {
                ces.add(ce("无法被证伪的假设",
                        "没有数字的假设，沙盘跑多少次都证明不了它错。你打算用哪个指标、降到多少来判定它成立？",
                        "把假设改写成带数字的版本，再委托研究员分析",
                        basis("hypothesis", str(hyp.get("id")), "你的假设")));
            }
            ces.add(ce("现状为什么剩这么多",
                    over.get("title") + "：" + over.get("detail") + " 如果只改预测方式而不改" + th.labels.get("batches").label() + "，后面的批次依然无法按实际情况调整。",
                    "比较" + th.labels.get("batches").label() + "为 1 次与 4 次的运行结果",
                    basis("dataset-fact", str(over.get("key")), str(over.get("title")))));
        }

        if (ces.size() > 5) ces = new ArrayList<>(ces.subList(0, 5));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("headline", "我对这条" + (hyp == null ? "方案" : "假设") + "有 " + ces.size() + " 个反例，建议先验证再决定");
        out.put("summary", "我的职责是找漏洞，不是给答案。下面每条反例都附了验证方法，可以在沙盘里亲自核对。");
        out.put("points", List.of());
        out.put("suggestion", null);
        out.put("counterexamples", ces);
        out.put("warnings", List.of());
        out.put("confidence", 0.7);
        return out;
    }

    // ---------------- 策略师：只在常规周数据上寻优 ----------------
    private Map<String, Object> strategist(AgentRequest req) {
        Theme th = req.theme();
        if ("sensitivity".equals(req.taskType())) return sensitivity(req);
        Params now = currentParams(req.context(), th);
        Params best = null;
        double bestScore = -1e9;
        int n = 0;
        for (double ratio : new double[]{0.94, 0.96, 0.98, 1.00, 1.02, 1.04, 1.06, 1.08})
            for (double buffer : new double[]{0, 0.04, 0.08})
                for (int batches : new int[]{1, 2, 3, 4, 5, 6})
                    for (double invest : new double[]{0, 0.05, 0.1, 0.2})
                        for (double simplify : new double[]{0, 0.1, 0.2, 0.3}) {
                            Params p = new Params("rolling", ratio, buffer, batches, 0, invest, simplify);
                            n++;
                            double s = num(Simulator.run(th, p, "normal").get("score"));
                            if (s > bestScore) { bestScore = s; best = p; }
                        }

        Map<String, Object> rm = metrics(th, best, "normal");
        List<Map<String, Object>> points = new ArrayList<>();
        Map<String, Object> bm = best.toMap();
        Map<String, Object> nm = now.toMap();
        for (String k : List.of("forecast", "ratio", "buffer", "batches", "surgeReserve", "serviceInvest", "simplify")) {
            if (!String.valueOf(bm.get(k)).equals(String.valueOf(nm.get(k)))) {
                String effect = switch (k) {
                    case "forecast" -> "更能跟上星期规律";
                    case "ratio" -> num(bm.get(k)) < num(nm.get(k)) ? "少准备一点，直接减少剩余" : "多准备一点，避免售罄";
                    case "buffer" -> "减少多余的安全量";
                    case "batches" -> "后面的批次能按实际情况调整";
                    case "surgeReserve" -> "预留应对突发的余量";
                    case "serviceInvest" -> "缩短排队";
                    default -> "降低采购与剩余";
                };
                points.add(point(th.labels.get(k).label() + "：" + fmtVal(th, k, nm.get(k)) + " → " + fmtVal(th, k, bm.get(k)) + "，" + effect,
                        basis("search", "grid-" + n, n + " 组参数对比（常规周）")));
            }
        }
        points.add(point("预计常规周" + th.wasteLabel + "减少 " + rm.get("wasteReductionPct") + "%，平均" + th.waitLabel + " " + rm.get("avgWaitMin")
                        + " 分钟（现状 " + round1(num(th.baseline().get("avgWait"))) + " 分钟），成本 " + rm.get("costDeltaPct") + "%。",
                basis("run", "optimize-best", "策略师最优方案 · 常规周模拟")));

        Map<String, Object> suggestion = new LinkedHashMap<>();
        suggestion.put("params", best.toMap());
        suggestion.put("expected", rm);
        suggestion.put("scenario", "normal");

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("headline", "常规周最优组合：" + th.wasteLabel + "预计减少 " + rm.get("wasteReductionPct") + "%，" + th.waitLabel + " " + rm.get("avgWaitMin") + " 分钟");
        out.put("summary", "我在近 4 周常规客流数据上比较了 " + n + " 组参数，按「浪费减幅 40%、排队 20%、不缺餐 20%、成本 20%」打分，得分最高的一组如下。你可以把它载入沙盘，也可以只参考方向。");
        out.put("points", points);
        out.put("suggestion", suggestion);
        out.put("counterexamples", List.of());
        out.put("warnings", List.of("本次优化只使用了常规周数据；数据里没有出现过的情况不在优化范围内。"));
        out.put("confidence", 0.86);
        return out;
    }

    private Map<String, Object> sensitivity(AgentRequest req) {
        Theme th = req.theme();
        Params p = currentParams(req.context(), th);
        Map<String, Object> base = metrics(th, p, "normal");
        String[] keys = {"ratio", "buffer", "batches", "surgeReserve", "serviceInvest", "simplify"};
        double[] deltas = {0.06, 0.05, 1, 0.10, 0.10, 0.10};
        List<Map<String, Object>> points = new ArrayList<>();
        for (int i = 0; i < keys.length; i++) {
            String k = keys[i];
            Map<String, Object> patch = new LinkedHashMap<>();
            double v = num(p.toMap().get(k)) + deltas[i];
            patch.put(k, k.equals("batches") ? (int) Math.min(6, v) : round2(v));
            Map<String, Object> r = metrics(th, p.merge(patch), "normal");
            points.add(point(th.labels.get(k).label() + " 提高 " + (k.equals("batches") ? "1" : deltas[i]) + "：常规周" + th.wasteLabel + " "
                            + signed(r.get("wasteReductionPct"), base.get("wasteReductionPct")) + "，" + th.waitLabel + " " + signed(r.get("avgWaitMin"), base.get("avgWaitMin"))
                            + " 分钟，" + th.unservedLabel + "占比 " + signed(r.get("unservedPct"), base.get("unservedPct")) + "%，成本 "
                            + signed(r.get("costDeltaPct"), base.get("costDeltaPct")) + "%。",
                    basis("run", "sensitivity-" + k, "沙盘对照实验（常规周）")));
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("headline", "当前方案对 6 个参数的敏感度（常规周）");
        out.put("summary", "下面的数字是每个参数单独上调一档后，各项指标相对当前方案的变化量。变化越大，说明这个杠杆越值得优先调整。");
        out.put("points", points);
        out.put("suggestion", null);
        out.put("counterexamples", List.of());
        out.put("warnings", List.of());
        out.put("confidence", 0.74);
        return out;
    }

    // ---------------- 工具 ----------------
    private static Map<String, Object> fact(Theme th, String keyPart) {
        return th.facts.stream().filter(f -> str(f.get("key")).contains(keyPart)).findFirst().orElse(th.facts.get(3));
    }

    private static Map<String, Object> peakSlot(Theme th) {
        Map<String, Object> peak = null;
        for (Map<String, Object> s : listOf(th.datasetSummary().get("slots"))) {
            if (peak == null || num(s.get("avgPerDay")) > num(peak.get("avgPerDay"))) peak = s;
        }
        return peak;
    }

    private static int maxIndex(double[] a) {
        int idx = 0;
        for (int i = 1; i < a.length; i++) if (a[i] > a[idx]) idx = i;
        return idx;
    }

    /** 一次沙盘运行的摘要指标。 */
    private static Map<String, Object> metrics(Theme th, Params p, String scenario) {
        Map<String, Object> r = Simulator.run(th, p, scenario);
        Map<String, Object> m = map(r.get("metrics"));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("scenario", scenario);
        out.put("waste", m.get("waste"));
        out.put("wasteReductionPct", m.get("wasteReductionPct"));
        out.put("avgWaitMin", m.get("avgWaitMin"));
        out.put("unservedPct", m.get("unservedPct"));
        out.put("costDeltaPct", m.get("costDeltaPct"));
        out.put("passed", r.get("passed"));
        out.put("failed", listOf(r.get("constraints")).stream()
                .filter(c -> !Boolean.TRUE.equals(c.get("passed"))).map(c -> str(c.get("code"))).toList());
        return out;
    }

    private static Params currentParams(Map<String, Object> ctx, Theme th) {
        Map<String, Object> plan = map(ctx.get("plan"));
        if (plan != null && plan.get("params") != null) {
            try {
                return Params.fromMap(map(plan.get("params")));
            } catch (Exception ignored) {
                // 参数不完整时退回现状参数
            }
        }
        return th.baselineParams;
    }

    private static String fmtVal(Theme th, String k, Object v) {
        return "forecast".equals(k) ? optionLabel(th, "forecast", String.valueOf(v)) : String.valueOf(v);
    }

    private static String optionLabel(Theme th, String key, String value) {
        return th.labels.get(key).options().stream().filter(o -> value.equals(o.get("value")))
                .map(o -> o.get("label")).findFirst().orElse(value);
    }

    /** 相对变化量，例如 "+1.2" 或 "-0.4"。 */
    private static String signed(Object a, Object b) {
        double d = num(a) - num(b);
        return (d >= 0 ? "+" : "") + round1(d);
    }

    private static String round1(double d) { return String.valueOf(Math.round(d * 10) / 10.0); }

    private static double round2(double d) { return Math.round(d * 100) / 100.0; }

    private static boolean containsAny(String s, String... words) {
        for (String w : words) if (s.contains(w)) return true;
        return false;
    }

    private static Map<String, Object> point(String text, Map<String, Object> basis) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("text", text);
        m.put("basis", List.of(basis));
        m.put("verified", false);
        return m;
    }

    private static Map<String, Object> ce(String title, String text, String checkHint, Map<String, Object> basis) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("title", title);
        m.put("text", text);
        m.put("checkHint", checkHint);
        m.put("basis", List.of(basis));
        m.put("status", "open");
        return m;
    }

    private static Map<String, Object> basis(String type, String ref, String label) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("type", type);
        m.put("ref", ref);
        m.put("label", label);
        return m;
    }

    private static String str(Object o) { return o == null ? "" : String.valueOf(o); }

    private static double num(Object o) { return o instanceof Number n ? n.doubleValue() : 0; }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> map(Object o) { return o instanceof Map<?, ?> m ? (Map<String, Object>) m : null; }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> listOf(Object o) {
        return o instanceof List<?> l ? (List<Map<String, Object>>) l : List.of();
    }
}
