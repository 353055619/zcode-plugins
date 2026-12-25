package com.godw.atlas.learn.theme;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 一个可运行的沙盘主题：合成需求数据、成本结构、约束和参数文案。
 * 三个主题共用同一套"需求—供给—余量—排队"模拟内核，只是业务名词不同。
 */
public final class Theme {
    public String code;
    public String name;
    public String tagline;
    public String unit;
    public String wasteLabel;
    public String waitLabel;
    public String unservedLabel;
    public String costLabel = "每周运营成本";
    public String challengeTitle;
    public String brief;
    public String goal;
    public String[] slotLabels;
    public double[] slotDemand;
    public String[] dayLabels = {"周一", "周二", "周三", "周四", "周五"};
    public double[] dayFactor = {1.00, 0.96, 1.05, 0.98, 0.90};
    public double unitCost;
    public double baseServiceRate;
    public double baseLabor;
    public double batchCost;
    public double activationCost;
    public double investBudget;
    public double salvageRate;
    /** 无法通过管理消除的结构性损耗占服务量的比例 */
    public double structuralWasteRate = 0.04;
    public double patienceMin;
    public double maxUnservedPct;
    public double wasteTargetPct;
    public double budgetTolerance;
    public com.godw.atlas.learn.sim.Params baselineParams;
    public List<Scenario> scenarios = new ArrayList<>();
    public List<Map<String, Object>> facts = new ArrayList<>();
    public Map<String, ParamLabels> labels = new LinkedHashMap<>();
    public String reserveReason;

    private volatile Map<String, Object> baseline;

    public Scenario scenario(String code) {
        for (Scenario s : scenarios) {
            if (s.code().equals(code)) return s;
        }
        throw new IllegalArgumentException("未知情境：" + code);
    }

    /** 现状方案在常规周的运行结果，作为所有对比的基准。 */
    public Map<String, Object> baseline() {
        Map<String, Object> b = baseline;
        if (b == null) {
            synchronized (this) {
                if (baseline == null) baseline = com.godw.atlas.learn.sim.Simulator.simulate(this, baselineParams, scenario("normal"));
                b = baseline;
            }
        }
        return b;
    }

    /** 合成需求数据的可见摘要（Agent 与页面都会引用）。 */
    public Map<String, Object> datasetSummary() {
        Map<String, Object> m = new LinkedHashMap<>();
        List<Map<String, Object>> slots = new ArrayList<>();
        double weekTotal = 0;
        for (int t = 0; t < slotDemand.length; t++) {
            double avg = 0;
            for (double d : dayFactor) avg += slotDemand[t] * d;
            avg /= dayFactor.length;
            weekTotal += avg * dayFactor.length;
            slots.add(new LinkedHashMap<>(Map.of("slot", slotLabels[t], "avgPerDay", Math.round(avg), "share", 0.0)));
        }
        double finalWeekTotal = weekTotal;
        slots.forEach(s -> s.put("share", Math.round(1000.0 * ((Number) s.get("avgPerDay")).doubleValue() * dayFactor.length / finalWeekTotal) / 1000.0));
        m.put("slots", slots);
        m.put("avgPerDay", Math.round(weekTotal / dayFactor.length));
        m.put("weekTotal", Math.round(weekTotal));
        m.put("days", java.util.stream.IntStream.range(0, dayLabels.length)
                .mapToObj(i -> (Object) Map.of("day", dayLabels[i], "factor", dayFactor[i])).toList());
        return m;
    }
}
