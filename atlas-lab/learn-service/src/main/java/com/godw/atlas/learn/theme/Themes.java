package com.godw.atlas.learn.theme;

import com.godw.atlas.learn.sim.Params;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** 三个预置主题（数据均为合成数据）。 */
public final class Themes {
    private static final Map<String, Theme> ALL = new java.util.LinkedHashMap<>();

    static {
        ALL.put("canteen", canteen());
        ALL.put("library", library());
        ALL.put("hotwater", hotwater());
    }

    public static Theme get(String code) {
        Theme t = ALL.get(code);
        if (t == null) throw new IllegalArgumentException("未知主题：" + code);
        return t;
    }

    public static List<Theme> all() {
        return new ArrayList<>(ALL.values());
    }

    /** 默认情境：常规周；factor 全为 1。 */
    private static double[][] ones() {
        double[][] f = new double[5][6];
        for (double[] row : f) java.util.Arrays.fill(row, 1.0);
        return f;
    }

    private static Scenario normal(String desc) {
        return new Scenario("normal", "常规周", desc, ones(), ones());
    }

    // ---------- 校园食堂 ----------
    private static Theme canteen() {
        Theme t = new Theme();
        t.code = "canteen";
        t.name = "校园食堂";
        t.tagline = "让校园食堂少浪费 30%，同时不增加午间排队时间";
        t.challengeTitle = "食堂浪费减三成，排队不变长";
        t.brief = "学校第一食堂近一个月每周剩余餐食三千多份，直接损耗两万多元。后勤希望把剩余餐食减少 30%，"
                + "但午间平均排队时间不能比现在更长，也不能让更多学生吃不上饭。你拿到的是近 4 周的客流与备餐合成数据。";
        t.goal = "在预算不增加的前提下，把剩余餐食减少 30% 以上，同时平均排队时间不高于现状、缺餐率不超过 1.5%。";
        t.unit = "份";
        t.wasteLabel = "剩余餐食";
        t.waitLabel = "平均排队时间";
        t.unservedLabel = "未就餐人数";
        t.slotLabels = new String[]{"11:00–11:30", "11:30–12:00", "12:00–12:30", "12:30–13:00", "13:00–13:30", "13:30–14:00"};
        t.slotDemand = new double[]{320, 1100, 1250, 760, 280, 90};
        t.unitCost = 6.2;
        t.baseServiceRate = 33;
        t.baseLabor = 18000;
        t.batchCost = 40;
        t.activationCost = 600;
        t.investBudget = 40000;
        t.salvageRate = 0.5;
        t.patienceMin = 25;
        t.maxUnservedPct = 1.5;
        t.wasteTargetPct = 30;
        t.budgetTolerance = 0;
        t.baselineParams = new Params("fixed", 1.08, 0.08, 1, 0, 0, 0);
        double[][] surge = ones();
        surge[2] = new double[]{1.15, 1.35, 1.35, 1.35, 1.10, 1.0};
        double[][] supply = ones();
        supply[1] = new double[]{0.82, 0.88, 1.0, 1.0, 1.0, 1.0};
        t.scenarios.add(normal("按近 4 周平均客流运行，没有突发事件。"));
        t.scenarios.add(new Scenario("surge", "突发客流周", "周三社团开放日：11:30 起一小时客流比平时多 35%，12:00 前后集中到达。", surge, ones()));
        t.scenarios.add(new Scenario("supply", "供应波动周", "周二主荤原料延迟到货，11:00–12:00 可供餐食减少 12–18%。", ones(), supply));
        t.labels.put("forecast", ParamLabels.select("备餐预测方式", "决定每天按什么口径预估顾客数",
                new String[][]{{"fixed", "按历史平均", "现状：整月平均，看不出周三更高，也看不到突发"},
                        {"rolling", "按近 7 天滚动", "跟上星期规律，但对没出现过的事件仍然滞后"},
                        {"realtime", "实时销量动态校正", "每个时段开始 5 分钟后按实际到场修正后几批备餐"}}));
        t.labels.put("ratio", ParamLabels.of("备餐系数", "每 100 位预计顾客备多少份。调低省料，但更容易售罄"));
        t.labels.put("buffer", ParamLabels.of("安全缓冲", "在备餐量上再加一层余量，减少售罄，但增加剩余"));
        t.labels.put("batches", ParamLabels.of("每时段分批备餐次数", "分批越多，后面的批次越能按实际销量调整；人工成本略增"));
        t.labels.put("surgeReserve", ParamLabels.of("高峰机动产能", "预留可临时加急的备餐比例，客流突增时启用并增开窗口，每次启用有成本"));
        t.labels.put("serviceInvest", ParamLabels.of("服务窗口投入", "把预算用于增开窗口，直接缩短排队"));
        t.labels.put("simplify", ParamLabels.of("菜品精简比例", "减少菜品数可降低采购与剩餐，但超过 35% 会引发满意度下降"));
        t.reserveReason = "客流比预测高出 10% 以上时，机动产能开始加急备餐并增开窗口，5 分钟后生效";
        t.facts.add(fact("F1", "午市日均 3,780 人", "近 4 周周一到周五午市客流均值", "weekday_avg"));
        t.facts.add(fact("F2", "周三是一周最高", "周三客流比周均高 5%，12:00–12:30 是全天峰值", "wed_peak"));
        t.facts.add(fact("F3", "现状多备 12%", "按历史平均备餐再加 8% 缓冲，末两个时段剩餐占全天 54%", "baseline_overprep"));
        t.facts.add(fact("F4", "第 3 周周三曾突发 +35%", "社团开放日，11:30 起一小时客流比平时多 35%，当天 12:10 起窗口排到门外", "spike_day"));
        t.facts.add(fact("F5", "备餐固定，不随当天调整", "现有流程一天只备一次餐，中途不补、不减", "fixed_batches"));
        return t;
    }

    // ---------- 图书馆座位 ----------
    private static Theme library() {
        Theme t = new Theme();
        t.code = "library";
        t.name = "图书馆座位";
        t.tagline = "期末月把高峰等位时间压到 8 分钟内，同时不增加运营成本";
        t.challengeTitle = "期末月：等位更短，空座更少";
        t.brief = "期末月图书馆每天有近 3,000 人次找座。高峰时段学生在门口排长队，同时三楼靠窗区域却整片空置——"
                + "因为开放区域按整月平均人数安排，不随当天到场情况调整。馆方希望在运营成本不增加的前提下，"
                + "把高峰等位时间明显压下来，并把空置座位时段减少 20%。";
        t.goal = "运营成本不高于现状，平均等位时间不超过 8 分钟，空置座位时段减少 20% 以上，因无座离开的学生不超过 2%。";
        t.unit = "座位·时段";
        t.wasteLabel = "空置座位时段";
        t.waitLabel = "平均等位时间";
        t.unservedLabel = "未入座人次";
        t.slotLabels = new String[]{"08:00–08:30", "09:30–10:00", "10:30–11:00", "11:30–12:00", "14:30–15:00", "19:30–20:00"};
        t.slotDemand = new double[]{420, 680, 760, 640, 520, 610};
        t.dayFactor = new double[]{1.00, 0.97, 1.04, 1.02, 1.12};
        t.unitCost = 1.6;
        t.baseServiceRate = 23;
        t.baseLabor = 9600;
        t.batchCost = 12;
        t.activationCost = 180;
        t.investBudget = 9000;
        t.salvageRate = 0.85;
        t.patienceMin = 20;
        t.maxUnservedPct = 2.0;
        t.wasteTargetPct = 20;
        t.budgetTolerance = 0;
        t.baselineParams = new Params("fixed", 1.15, 0.08, 1, 0, 0, 0);
        double[][] exam = ones();
        exam[4] = new double[]{1.2, 1.3, 1.4, 1.35, 1.2, 1.15};
        double[][] repair = ones();
        repair[2] = new double[]{0.75, 0.7, 0.7, 0.8, 1.0, 1.0};
        t.scenarios.add(normal("按近 4 周平均到场人次运行。"));
        t.scenarios.add(new Scenario("exam", "考试周高峰", "周五各时段到场人次比平时多 15–40%，10:30–11:00 最集中。", exam, ones()));
        t.scenarios.add(new Scenario("repair", "楼层检修", "周三上午三楼消防检修，09:30–11:00 可开放座位减少 20–30%。", ones(), repair));
        t.labels.put("forecast", ParamLabels.select("座位需求预测方式", "决定每天按什么口径预估到场人数",
                new String[][]{{"fixed", "按整月平均", "现状：看不出周五更高，也看不到考试周"},
                        {"rolling", "按上周同期", "跟上星期规律，对突发高峰仍然滞后"},
                        {"realtime", "实时到场校正", "每个时段开始 5 分钟后按闸机实际进场数修正开放区域"}}));
        t.labels.put("ratio", ParamLabels.of("座位开放系数", "每 100 位预计到场者开放多少座位。调低省运营成本，但更容易无座"));
        t.labels.put("buffer", ParamLabels.of("预留缓冲座位", "再多开一些座位作为余量，减少无座，但增加空置"));
        t.labels.put("batches", ParamLabels.of("每时段分批开放次数", "按到场情况分批开放区域，后面的批次可按实际人数调整"));
        t.labels.put("surgeReserve", ParamLabels.of("高峰机动座位", "预留可临时开放的研讨区座位比例，高峰时启用并增派核验人手，每次启用有成本"));
        t.labels.put("serviceInvest", ParamLabels.of("自助签到设备投入", "把预算用于增设自助签到机，直接缩短门口排队"));
        t.labels.put("simplify", ParamLabels.of("区域精简比例", "关闭低利用率区域可降低能耗，但超过 35% 会引发满意度下降"));
        t.reserveReason = "到场人数比预测高出 10% 以上时，机动座位开放并增派人手核验，5 分钟后生效";
        t.facts.add(fact("F1", "日均 3,630 人次找座", "近 4 周开馆时段闸机进场人次均值", "gate_avg"));
        t.facts.add(fact("F2", "周五最高", "周五到场比周均高 12%，10:30–11:00 是全天峰值", "fri_peak"));
        t.facts.add(fact("F3", "现状多开 15% 座位", "按整月平均开放区域，再加 8% 缓冲，下午空置最明显", "baseline_overprep"));
        t.facts.add(fact("F4", "去年考试周曾 +40%", "考试周周五 10:30–11:00 到场比平时多 40%，门口排队超过 25 分钟", "exam_spike"));
        t.facts.add(fact("F5", "开放区域一天一定", "开放区域当天不调整，中途不加开、不关闭", "fixed_batches"));
        return t;
    }

    // ---------- 宿舍热水 ----------
    private static Theme hotwater() {
        Theme t = new Theme();
        t.code = "hotwater";
        t.name = "宿舍热水";
        t.tagline = "宿舍热水能耗降 25%，高峰不断供";
        t.challengeTitle = "热水少耗两成半，晚高峰不断供";
        t.brief = "六号宿舍楼每晚 17:30–20:30 集中供应洗浴热水。目前按固定时间表整箱加热，"
                + "夜里剩余热水自然降温，能耗白白浪费；而 21:00 前后又常有人反映水压不足、水温不稳。"
                + "能源管理希望在总预算不增加的前提下，把热水能耗降低 25%，同时晚高峰不出现断供。";
        t.goal = "总成本不高于现状，多余热水（散热浪费）减少 25% 以上，平均等水时间不超过现状，无法正常用水的人次不超过 2%。";
        t.unit = "十升";
        t.wasteLabel = "多余热水";
        t.waitLabel = "平均等水时间";
        t.unservedLabel = "无法正常用水人次";
        t.slotLabels = new String[]{"17:30–18:00", "18:00–18:30", "18:30–19:00", "19:00–19:30", "19:30–20:00", "20:00–20:30"};
        t.slotDemand = new double[]{300, 620, 880, 940, 700, 420};
        t.dayFactor = new double[]{1.00, 0.98, 1.03, 1.02, 1.08};
        t.unitCost = 3.4;
        t.baseServiceRate = 40;
        t.baseLabor = 3200;
        t.batchCost = 30;
        t.activationCost = 260;
        t.investBudget = 9000;
        t.salvageRate = 0.7;
        t.patienceMin = 12;
        t.maxUnservedPct = 2.0;
        t.wasteTargetPct = 25;
        t.budgetTolerance = 0;
        t.baselineParams = new Params("fixed", 1.14, 0.08, 1, 0, 0, 0);
        double[][] cold = ones();
        cold[2] = new double[]{1.2, 1.4, 1.4, 1.35, 1.2, 1.1};
        double[][] boiler = ones();
        boiler[1] = new double[]{0.7, 0.75, 0.8, 1.0, 1.0, 1.0};
        t.scenarios.add(normal("按近 4 周平均用水量运行。"));
        t.scenarios.add(new Scenario("coldwave", "寒潮来袭", "周三寒潮，晚间洗浴需求比平时多 10–40%，18:00–19:30 最集中。", cold, ones()));
        t.scenarios.add(new Scenario("boiler", "锅炉检修", "周二 1 号锅炉停机，17:30–19:00 供热能力下降 20–30%。", ones(), boiler));
        t.labels.put("forecast", ParamLabels.select("用水需求预测方式", "决定每晚按什么口径预估用水量",
                new String[][]{{"fixed", "按月均用水", "现状：看不出周五更高，也看不到寒潮"},
                        {"rolling", "按上周同期", "跟上星期规律，对寒潮仍然滞后"},
                        {"realtime", "实时用水校正", "每个时段开始 5 分钟后按实际流量修正后续加热"}}));
        t.labels.put("ratio", ParamLabels.of("加热系数", "每 100 单位预计用水加热多少。调低省能耗，但更容易供不上"));
        t.labels.put("buffer", ParamLabels.of("保温缓冲", "多加热一些作为余量，减少断供，但增加多余热水"));
        t.labels.put("batches", ParamLabels.of("每时段分批加热次数", "分批越多，后面的批次越能按实际用水调整；人工巡检成本略增"));
        t.labels.put("surgeReserve", ParamLabels.of("即热补充能力", "预留可即时启动的电加热比例，需求突增时启用并加压，每次启用电费较高"));
        t.labels.put("serviceInvest", ParamLabels.of("管路泵压投入", "把预算用于加装增压泵，直接缩短等水时间"));
        t.labels.put("simplify", ParamLabels.of("供水时段精简比例", "缩短供水窗口可减少保温损耗，但超过 35% 会引发满意度下降"));
        t.reserveReason = "用水量比预测高出 10% 以上时，即热设备启动并加压，5 分钟后补上";
        t.facts.add(fact("F1", "晚高峰日均 3,960 单位", "近 4 周每晚 17:30–20:30 热水用量均值", "flow_avg"));
        t.facts.add(fact("F2", "周五最高", "周五用水比周均高 8%，19:00–19:30 是全天峰值", "fri_peak"));
        t.facts.add(fact("F3", "现状多加热 14%", "按固定时间表整箱加热，再加 8% 缓冲，次日清晨仍有余温", "baseline_overprep"));
        t.facts.add(fact("F4", "去年 12 月寒潮 +40%", "寒潮当晚 18:30–19:00 用水比平时多 40%，三楼以上水压不足", "cold_spike"));
        t.facts.add(fact("F5", "加热按固定时间表", "一天只排一次加热计划，中途不加、不减", "fixed_batches"));
        return t;
    }

    private static Map<String, Object> fact(String id, String title, String detail, String key) {
        Map<String, Object> m = new java.util.LinkedHashMap<>();
        m.put("id", id);
        m.put("title", title);
        m.put("detail", detail);
        m.put("key", key);
        m.put("source", "synthetic-dataset");
        return m;
    }

    private Themes() {}
}
