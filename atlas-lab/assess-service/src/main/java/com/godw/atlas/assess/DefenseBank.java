package com.godw.atlas.assess;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 答辩题生成：针对主题的新情境出 5 道题（两道开放题、一道方案题、一道数值估算、一道单选），
 * 每道题带要点组，供本地评分器逐条核对。题目文字使用学习服务传来的主题业务名词。
 */
final class DefenseBank {
    private DefenseBank() {}

    /** 每个主题、每类情境的单选题（正确项固定为第 2 项）。 */
    private static final Map<String, List<String>> CHOICE = Map.of(
            "canteen", List.of("把备餐系数整体调高 15%，其他不动", "启动高峰机动产能并增开窗口，优先保证 12:00 前后的供给", "把菜品精简到 3 种", "关闭两个窗口以节省人工"),
            "canteen#2", List.of("等原料到位再开餐", "先用其他菜品补位，机动产能把备餐向后两个时段倾斜", "整体少备 20%", "照常备餐"),
            "library", List.of("按整月平均开放区域", "临时开放机动座位并增派核验人手，优先消化 10:30 的高峰", "关闭三楼以节省能耗", "暂停当天预约系统"),
            "library#2", List.of("照常开放所有区域", "把读者引导到其他楼层，机动座位补上检修损失的容量", "当天闭馆", "只开放一楼"),
            "hotwater", List.of("整体多加热 40%", "启动即热补充并加压，优先保证 18:30–19:30 的供水", "把供水时段缩短 40%", "关闭低楼层阀门"));

    static List<Map<String, Object>> build(Map<String, Object> meta, int scenarioIdx) {
        @SuppressWarnings("unchecked") List<Map<String, Object>> scenarios = (List<Map<String, Object>>) meta.get("scenarios");
        @SuppressWarnings("unchecked") List<Map<String, Object>> facts = (List<Map<String, Object>>) meta.get("defenseFacts");
        Map<String, Object> sc = scenarios.get(scenarioIdx);
        Map<String, Object> fact = facts.get(scenarioIdx);
        String name = str(meta.get("name")), waste = str(meta.get("wasteLabel")), wait = str(meta.get("waitLabel")), unserved = str(meta.get("unservedLabel"));
        String unit = str(meta.get("unit"));
        @SuppressWarnings("unchecked") Map<String, String> labels = (Map<String, String>) meta.get("paramLabels");
        String reserve = labels.get("surgeReserve"), invest = labels.get("serviceInvest"), forecast = labels.get("forecast");
        boolean supply = scenarioIdx == 2;
        List<Map<String, Object>> qs = new ArrayList<>();

        Map<String, Object> q1 = new LinkedHashMap<>();
        q1.put("id", "q1");
        q1.put("dim", "framing");
        q1.put("type", "text");
        q1.put("title", "这个情境改变了什么");
        q1.put("stem", "请用一两句话说明：「" + sc.get("name") + "」改变了问题的哪个前提？你首先守住的两条约束是什么？");
        q1.put("keyPoints", List.of(
                Map.of("point", supply ? "指出供给侧能力下降或到货延迟" : "指出需求侧突然增加", "words", supply ? List.of("供应", "供热", "检修", "停机", "延迟", "到货", "能力", "减少", "下降", "关", "开放") : List.of("客流", "到场", "用水", "需求", "增加", "多", "高", "集中", "寒潮", "考试周", "突增")),
                Map.of("point", "点名要守住的约束（排队/缺餐/成本等）", "words", List.of(wait, "排队", "等位", "等水", unserved, "缺餐", "断供", "成本", "预算", waste, "剩余", "空置", "约束"))));
        qs.add(q1);

        Map<String, Object> q2 = new LinkedHashMap<>();
        q2.put("id", "q2");
        q2.put("dim", "tradeoff");
        q2.put("type", "text");
        q2.put("title", "参数取舍");
        q2.put("stem", "你会调整哪两个参数（写出参数名和方向，例如“" + reserve + "调到 25%”）？各付出什么代价？");
        q2.put("keyPoints", List.of(
                Map.of("point", "动用应对突发的杠杆（机动产能/实时校正/服务投入）", "words", List.of("机动", reserve, "实时", "校正", forecast, "窗口", "签到", "泵压", invest, "分批", "批次")),
                Map.of("point", "写出第二个具体参数", "words", List.of("系数", "缓冲", "精简", "分批", "批次", "机动", "投入", reserve, invest)),
                Map.of("point", "承认代价（成本/浪费/人工/满意度）", "words", List.of("成本", "代价", "预算", "浪费", "剩余", waste, "人工", "电费", "钱", "满意度", "空置"))));
        qs.add(q2);

        Map<String, Object> q3 = new LinkedHashMap<>();
        q3.put("id", "q3");
        q3.put("dim", "transfer");
        q3.put("type", "number");
        q3.put("title", "需求估算");
        q3.put("stem", "按数据估算：" + fact.get("day") + " " + fact.get("slot") + " 这个时段的需求约为多少" + unit + "？（平时该时段约 " + fact.get("baseDemand") + " " + unit
                + "，这个情境下的系数是 " + fact.get("demandFactor") + "）把你打算准备的量填进去。");
        q3.put("expected", fact.get("expectedDemand"));
        q3.put("unit", unit);
        qs.add(q3);

        Map<String, Object> q4 = new LinkedHashMap<>();
        q4.put("id", "q4");
        q4.put("dim", "transfer");
        q4.put("type", "choice");
        q4.put("title", "当天只能做一个动作");
        q4.put("stem", "如果当天只能做一个动作，你选哪个？");
        List<String> options = CHOICE.get(str(meta.get("name")).equals("校园食堂") ? (supply ? "canteen#2" : "canteen")
                : str(meta.get("name")).equals("图书馆座位") ? (supply ? "library#2" : "library") : "hotwater");
        q4.put("options", options);
        q4.put("correct", 1);
        qs.add(q4);

        Map<String, Object> q5 = new LinkedHashMap<>();
        q5.put("id", "q5");
        q5.put("dim", "evidence");
        q5.put("type", "text");
        q5.put("title", "警戒线");
        q5.put("stem", "你会盯住哪两个指标作为警戒线？各自到多少就说明方案必须改？请写出指标和数字。");
        q5.put("keyPoints", List.of(
                Map.of("point", "点名一个核心指标", "words", List.of(waste, "剩余", wait, "排队", "等位", "等水", unserved, "缺餐", "断供", "成本", "预算", "空置")),
                Map.of("point", "给出具体的数字阈值", "words", List.of("0", "1", "2", "3", "4", "5", "6", "7", "8", "9")),
                Map.of("point", "点名第二个指标", "words", List.of(waste, "剩余", wait, "排队", "等位", "等水", unserved, "缺餐", "断供", "成本", "预算", "空置"))));
        qs.add(q5);
        return qs;
    }

    static String str(Object o) { return o == null ? "" : String.valueOf(o); }
}
