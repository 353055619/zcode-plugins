package com.godw.atlas.learn.sim;

import com.godw.atlas.learn.theme.Scenario;
import com.godw.atlas.learn.theme.Theme;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;

/**
 * 沙盘模拟内核：按"时段内逐分钟"推进需求、供给、余量与排队。
 * 所有数据来自主题的合成需求数据，同一组参数与情境的结果可复现。
 */
public final class Simulator {
    public static final int MINUTES = 30;
    /** 时段内每分钟的到达占比：前几分钟更集中 */
    static final double[] SHAPE = buildShape();
    /** 前 5 分钟的到达占比，用于"实时校正"的观测 */
    static final double PREFIX_SHARE = Arrays.stream(SHAPE).limit(5).sum();

    private Simulator() {}

    public static Map<String, Object> run(Theme th, Params p, String scenarioCode) {
        Map<String, Object> r = simulate(th, p, th.scenario(scenarioCode));
        Map<String, Object> b = th.baseline();

        double waste = dbl(r, "waste"), baseWaste = dbl(b, "waste");
        double wasteReduction = baseWaste > 0 ? (baseWaste - waste) / baseWaste * 100 : 0;
        double avgWait = dbl(r, "avgWait"), baseWait = dbl(b, "avgWait");
        double unservedPct = dbl(r, "unservedPct");
        double cost = dbl(r, "cost"), baseCost = dbl(b, "cost");
        double satisfaction = dbl(r, "satisfaction");

        List<Map<String, Object>> cons = new ArrayList<>();
        cons.add(constraint("waste", th.wasteLabel + "比现状减少 ≥ " + (int) th.wasteTargetPct + "%", wasteReduction >= th.wasteTargetPct - 1e-9,
                round1(wasteReduction), th.wasteTargetPct, "%"));
        cons.add(constraint("wait", th.waitLabel + "不高于现状（" + round1(baseWait) + " 分钟）", avgWait <= baseWait + 0.05,
                round1(avgWait), round1(baseWait), "分钟"));
        cons.add(constraint("serve", th.unservedLabel + "占比 ≤ " + th.maxUnservedPct + "%", unservedPct <= th.maxUnservedPct + 1e-9,
                round2(unservedPct), th.maxUnservedPct, "%"));
        // 成本按"每百单位服务量"比较，避免突发周因服务人数变多而被误判超支
        double unitBase = dbl(b, "served") > 0 ? baseCost / dbl(b, "served") * 100 : 0;
        double unitNow = dbl(r, "served") > 0 ? cost / dbl(r, "served") * 100 : 0;
        cons.add(constraint("budget", th.costLabel + "（每百" + th.unit + "服务量）不高于现状（¥" + Math.round(unitBase) + "）", unitNow <= unitBase * (1 + th.budgetTolerance) + 0.01,
                Math.round(unitNow), Math.round(unitBase * (1 + th.budgetTolerance)), "元"));
        cons.add(constraint("experience", "满意度 ≥ 80%", satisfaction >= 0.8 - 1e-9, round1(satisfaction * 100), 80, "%"));
        long failed = cons.stream().filter(c -> !((Boolean) c.get("passed"))).count();

        double score = score(th, r, b, (int) failed);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("scenario", scenarioCode);
        out.put("scenarioName", th.scenario(scenarioCode).name());
        out.put("params", p.toMap());
        Map<String, Object> metrics = new LinkedHashMap<>();
        metrics.put("demand", Math.round(dbl(r, "demand")));
        metrics.put("served", Math.round(dbl(r, "served")));
        metrics.put("waste", Math.round(waste));
        metrics.put("wasteCost", Math.round(dbl(r, "wasteCost")));
        metrics.put("wasteReductionPct", round1(wasteReduction));
        metrics.put("avgWaitMin", round1(avgWait));
        metrics.put("maxWaitMin", round1(dbl(r, "maxWait")));
        metrics.put("unserved", Math.round(dbl(r, "unserved")));
        metrics.put("unservedPct", round2(unservedPct));
        metrics.put("cost", Math.round(cost));
        metrics.put("costDeltaPct", baseCost > 0 ? round1((cost - baseCost) / baseCost * 100) : 0);
        metrics.put("satisfactionPct", round1(satisfaction * 100));
        metrics.put("reserveActivations", (long) dbl(r, "activations"));
        metrics.put("costPerHundred", dbl(r, "served") > 0 ? Math.round(cost / dbl(r, "served") * 100) : 0);
        out.put("metrics", metrics);
        Map<String, Object> base = new LinkedHashMap<>();
        base.put("waste", Math.round(baseWaste));
        base.put("avgWaitMin", round1(baseWait));
        base.put("unservedPct", round2(dbl(b, "unservedPct")));
        base.put("cost", Math.round(baseCost));
        base.put("demand", Math.round(dbl(b, "demand")));
        out.put("baseline", base);
        out.put("constraints", cons);
        out.put("passed", failed == 0);
        out.put("failedCount", failed);
        out.put("score", Math.round(score * 10) / 10.0);
        out.put("days", r.get("days"));
        out.put("slots", r.get("slots"));
        out.put("insights", insights(th, r, p, scenarioCode));
        return out;
    }

    /** 不带约束判定的原始模拟结果；主题的现状基准也用它计算。 */
    public static Map<String, Object> simulate(Theme th, Params p, Scenario sc) {
        int D = th.dayFactor.length, S = th.slotDemand.length;
        double[][] base = new double[D][S];
        double[][] rolling = new double[D][S];
        double[] avgSlot = new double[S];
        Random rnd = new Random(th.code.hashCode() * 31L + 7);
        for (int t = 0; t < S; t++) {
            for (int d = 0; d < D; d++) {
                base[d][t] = th.slotDemand[t] * th.dayFactor[d];
                avgSlot[t] += base[d][t] / D;
                rolling[d][t] = base[d][t] * (1 + (rnd.nextDouble() - 0.5) * 0.12);
            }
        }
        boolean realtime = "realtime".equals(p.forecast());
        boolean useRolling = !"fixed".equals(p.forecast());
        double flexibility = 0.5 + 0.5 * (p.batches() - 1) / 5.0;
        double reserveEffect = switch (p.forecast()) {
            case "realtime" -> 1.0;
            case "rolling" -> 0.75;
            default -> 0.5;
        };
        double serviceRate = th.baseServiceRate * (1 + 0.9 * p.serviceInvest()) * (1 + 0.15 * p.simplify());
        double maxQueue = th.patienceMin * serviceRate;

        double waste = 0, wasteCost = 0, served = 0, demand = 0, waitSum = 0, maxWait = 0, stockout = 0, abandoned = 0;
        double ingredientCost = 0, activations = 0, realtimeDelta = 0;
        List<Map<String, Object>> days = new ArrayList<>(), slots = new ArrayList<>();

        for (int d = 0; d < D; d++) {
            double[] demandArr = new double[S], fcArr = new double[S], plannedArr = new double[S];
            double dayPlanned = 0;
            for (int t = 0; t < S; t++) {
                double dem = base[d][t] * sc.demandFactor()[d][t];
                double fc = useRolling ? rolling[d][t] : avgSlot[t];
                double planned = fc * p.ratio() * (1 + p.buffer());
                if (realtime) {
                    double needed = dem * p.ratio() * (1 + p.buffer());
                    double adj = (needed - planned) * flexibility;
                    planned = Math.max(planned + adj, fc * p.ratio() * (1 + p.buffer()) * 0.5);
                    realtimeDelta += planned - fc * p.ratio() * (1 + p.buffer());
                }
                demandArr[t] = dem;
                fcArr[t] = fc;
                plannedArr[t] = planned * sc.supplyFactor()[d][t];
                dayPlanned += plannedArr[t];
            }
            double reserveLeft = dayPlanned * p.surgeReserve() * reserveEffect;
            boolean cooking = false;
            int readyAt = -1, minuteOfDay = 0;
            int boostUntil = -1;
            double boost = 1 + 0.6 * p.surgeReserve() * reserveEffect;
            double cookingAmt = 0, carried = 0, queue = 0;
            double dWaste = 0, dServed = 0, dDemand = 0, dUnserved = 0, dWaitSum = 0;

            for (int t = 0; t < S; t++) {
                double dem = demandArr[t], fc = fcArr[t], planned = plannedArr[t];
                double openingStock = carried + planned;
                double units = openingStock;
                double sServed = 0, sStockout = 0, sAbandoned = 0, sWait = 0, sMaxWait = 0, peakQueue = queue;
                double slotMaxQueue = maxQueue;
                for (int m = 0; m < MINUTES; m++) {
                    double arrivals = dem * SHAPE[m];
                    if (cooking && minuteOfDay + m == readyAt) {
                        units += cookingAmt;
                        cooking = false;
                    }
                    boolean surgeSeen = realtime && m == 5 && dem > fc * 1.10;
                    boolean ranOut = units <= 1e-9 && queue + arrivals > 1e-9;
                    if (!cooking && reserveLeft > 0 && (ranOut || surgeSeen)) {
                        cookingAmt = Math.min(reserveLeft, Math.max(planned * 0.25, 20));
                        reserveLeft -= cookingAmt;
                        cooking = true;
                        readyAt = minuteOfDay + m + 5;
                        boostUntil = Math.max(boostUntil, minuteOfDay + m + 15); // 机动人员同时增开窗口
                        activations++;
                    }
                    double rate = minuteOfDay + m < boostUntil ? serviceRate * boost : serviceRate;
                    slotMaxQueue = th.patienceMin * rate;
                    queue += arrivals;
                    if (queue > peakQueue) peakQueue = queue;
                    double canServe = Math.min(queue, rate);
                    double fromStock = Math.min(canServe, units);
                    units -= fromStock;
                    queue -= fromStock;
                    sServed += fromStock;
                    if (!cooking && units <= 1e-9 && queue > 1e-9) {
                        // 售罄且没有补给在路上：还在排队的人直接离开
                        sStockout += queue;
                        queue = 0;
                    }
                    if (queue > slotMaxQueue) {
                        sAbandoned += queue - slotMaxQueue;
                        queue = slotMaxQueue;
                    }
                    sWait += queue;
                    sMaxWait = Math.max(sMaxWait, queue / rate);
                }
                minuteOfDay += MINUTES;
                double leftover = units;
                double structural = sServed * th.structuralWasteRate; // 份量误差、最后一份等无法避免的损耗
                double w = leftover * (1 - th.salvageRate) + structural;
                carried = leftover * th.salvageRate;
                waste += w;
                wasteCost += w * th.unitCost;
                served += sServed;
                demand += dem;
                stockout += sStockout;
                abandoned += sAbandoned;
                waitSum += sWait;
                maxWait = Math.max(maxWait, sMaxWait);
                ingredientCost += planned * th.unitCost * (1 - 0.15 * p.simplify());
                dWaste += w;
                dServed += sServed;
                dDemand += dem;
                dUnserved += sStockout + sAbandoned;
                dWaitSum += sWait;

                Map<String, Object> s = new LinkedHashMap<>();
                s.put("day", th.dayLabels[d]);
                s.put("slot", th.slotLabels[t]);
                s.put("demand", Math.round(dem));
                s.put("supply", Math.round(openingStock));
                s.put("served", Math.round(sServed));
                s.put("leftover", Math.round(leftover));
                s.put("unserved", Math.round(sStockout + sAbandoned));
                s.put("queueEnd", Math.round(queue));
                s.put("peakQueue", Math.round(peakQueue));
                s.put("maxWaitMin", round1(sMaxWait));
                slots.add(s);
            }
            // 闭市：剩余的带走部分全部计为浪费，仍在排队的人离开
            waste += carried;
            wasteCost += carried * th.unitCost;
            abandoned += queue;
            dUnserved += queue;
            queue = 0;
            if (cooking) { // 还在锅里的机动量也成了剩余
                waste += cookingAmt;
                wasteCost += cookingAmt * th.unitCost;
            }

            Map<String, Object> day = new LinkedHashMap<>();
            day.put("day", th.dayLabels[d]);
            day.put("demand", Math.round(dDemand));
            day.put("served", Math.round(dServed));
            day.put("waste", Math.round(dWaste + carried));
            day.put("unserved", Math.round(dUnserved));
            day.put("avgWaitMin", dServed > 0 ? round1(dWaitSum / dDemand) : 0);
            days.add(day);
        }
        double laborCost = th.baseLabor + (p.batches() - 1) * th.batchCost * S * D + activations * th.activationCost + p.serviceInvest() * th.investBudget;
        double unserved = stockout + abandoned;
        double satisfaction = 1 - 0.55 * Math.max(0, (p.simplify() - 0.35) / 0.05);
        double unservedPct = demand > 0 ? unserved / demand * 100 : 0;
        if (unservedPct > th.maxUnservedPct) satisfaction -= (unservedPct - th.maxUnservedPct) * 3;
        satisfaction = Math.max(0, Math.min(1, satisfaction));

        Map<String, Object> r = new LinkedHashMap<>();
        r.put("demand", demand);
        r.put("served", served);
        r.put("waste", waste);
        r.put("wasteCost", wasteCost);
        r.put("unserved", unserved);
        r.put("stockout", stockout);
        r.put("abandoned", abandoned);
        r.put("unservedPct", unservedPct);
        r.put("avgWait", served > 0 ? waitSum / demand : 0);
        r.put("maxWait", maxWait);
        r.put("cost", ingredientCost + laborCost);
        r.put("ingredientCost", ingredientCost);
        r.put("laborCost", laborCost);
        r.put("activations", activations);
        r.put("realtimeDelta", realtimeDelta);
        r.put("satisfaction", satisfaction);
        r.put("days", days);
        r.put("slots", slots);
        return r;
    }

    private static double score(Theme th, Map<String, Object> r, Map<String, Object> b, int failed) {
        double wasteReduction = dbl(b, "waste") > 0 ? (dbl(b, "waste") - dbl(r, "waste")) / dbl(b, "waste") * 100 : 0;
        double wasteScore = Math.max(0, Math.min(1.5, wasteReduction / th.wasteTargetPct)) / 1.5;
        double baseWait = dbl(b, "avgWait");
        double waitScore = clamp(1 - (dbl(r, "avgWait") - 2) / Math.max(1, baseWait + 5 - 2));
        double serveScore = clamp(1 - dbl(r, "unservedPct") / 4);
        double costScore = clamp((dbl(b, "cost") - dbl(r, "cost")) / dbl(b, "cost") / 0.2);
        return (0.4 * wasteScore + 0.2 * waitScore + 0.2 * serveScore + 0.2 * costScore) * 100 - 25 * failed;
    }

    private static List<String> insights(Theme th, Map<String, Object> r, Params p, String scenario) {
        List<String> out = new ArrayList<>();
        @SuppressWarnings("unchecked") List<Map<String, Object>> slots = (List<Map<String, Object>>) r.get("slots");
        Map<String, Object> worstUnserved = null, worstWaste = null, worstWait = null;
        for (Map<String, Object> s : slots) {
            if (worstUnserved == null || dbl(s, "unserved") > dbl(worstUnserved, "unserved")) worstUnserved = s;
            if (worstWaste == null || dbl(s, "waste") > 0) {
                if (worstWaste == null || dbl(s, "leftover") > dbl(worstWaste, "leftover")) worstWaste = s;
            }
            if (worstWait == null || dbl(s, "maxWaitMin") > dbl(worstWait, "maxWaitMin")) worstWait = s;
        }
        if (dbl(r, "unserved") > 0.5 && worstUnserved != null) {
            out.add(scenario.equals("normal") ? "" : "【" + th.scenario(scenario).name() + "】" + worstUnserved.get("day") + " " + worstUnserved.get("slot")
                    + " 供应缺口最大，约 " + worstUnserved.get("unserved") + " 人次" + th.unservedLabel.replace("人数", "").replace("人次", "") + "，需重点关注。");
        }
        if (worstWaste != null) {
            out.add("剩余最集中在 " + worstWaste.get("day") + " " + worstWaste.get("slot") + "，约 " + worstWaste.get("leftover") + " " + th.unit + "的" + th.wasteLabel + "。");
        }
        if (worstWait != null) {
            out.add("等待最长的时段是 " + worstWait.get("day") + " " + worstWait.get("slot") + "，最长 " + worstWait.get("maxWaitMin") + " 分钟。");
        }
        if (dbl(r, "activations") > 0) {
            out.add(th.labels.get("surgeReserve").label() + "启用了 " + (long) dbl(r, "activations") + " 次，每次都有成本。");
        }
        if ("realtime".equals(p.forecast())) {
            double d = dbl(r, "realtimeDelta");
            out.add(d < 0 ? "实时校正让本周总量比原计划少做 " + Math.round(-d) + " " + th.unit + "。" : "实时校正让本周总量比原计划多做 " + Math.round(d) + " " + th.unit + "，补上了突发缺口。");
        }
        return out;
    }

    private static Map<String, Object> constraint(String code, String label, boolean passed, Object actual, Object target, String unit) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("code", code);
        m.put("label", label);
        m.put("passed", passed);
        m.put("actual", actual);
        m.put("target", target);
        m.put("unit", unit);
        return m;
    }

    private static double[] buildShape() {
        double[] s = new double[MINUTES];
        double sum = 0;
        for (int m = 0; m < MINUTES; m++) {
            s[m] = 1 + 1.6 * Math.exp(-m / 9.0);
            sum += s[m];
        }
        for (int m = 0; m < MINUTES; m++) s[m] /= sum;
        return s;
    }

    static double dbl(Map<String, Object> m, String k) {
        Object v = m == null ? null : m.get(k);
        return v instanceof Number n ? n.doubleValue() : 0;
    }

    static double round1(double v) { return Math.round(v * 10) / 10.0; }
    static double round2(double v) { return Math.round(v * 100) / 100.0; }
    static double clamp(double v) { return Math.max(0, Math.min(1, v)); }
}
