package com.godw.atlas.learn.sim;

import com.godw.atlas.learn.theme.Theme;
import com.godw.atlas.learn.theme.Themes;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** 开发用校准工具：打印现状基准、策略师在常规周会选出的方案，以及候选稳健方案在各情境下的结果。 */
public final class Calibrate {
    public static void main(String[] args) {
        for (Theme th : Themes.all()) {
            System.out.println("==== " + th.code + " " + th.challengeTitle + " ====");
            for (String sc : codes(th)) System.out.println("  [" + sc + "] 现状基准: " + line(th, th.baselineParams, sc));
            Params best = null;
            double bestScore = -1e9;
            for (double ratio : new double[]{0.94, 0.96, 0.98, 1.00, 1.02, 1.04, 1.06, 1.08})
                for (double buffer : new double[]{0, 0.04, 0.08})
                    for (int batches : new int[]{1, 2, 3, 4, 5, 6})
                        for (double invest : new double[]{0, 0.05, 0.1, 0.2})
                            for (double simplify : new double[]{0, 0.1, 0.2, 0.3}) {
                                Params p = new Params("rolling", ratio, buffer, batches, 0, invest, simplify);
                                Map<String, Object> r = Simulator.run(th, p, "normal");
                                double sc = ((Number) r.get("score")).doubleValue();
                                if (sc > bestScore) { bestScore = sc; best = p; }
                            }
            System.out.println("  策略师常规周最优: " + best.toMap());
            for (String sc : codes(th)) System.out.println("  [" + sc + "] 策略师方案: " + line(th, best, sc));
            List<Params> cands = new ArrayList<>();
            for (double ratio : new double[]{1.0, 1.02, 1.04})
                for (int batches : new int[]{4, 5, 6})
                    for (double reserve : new double[]{0.1, 0.2, 0.3})
                        for (double invest : new double[]{0.1, 0.2, 0.3, 0.4})
                            for (double simplify : new double[]{0, 0.1, 0.2})
                                cands.add(new Params("realtime", ratio, 0.03, batches, reserve, invest, simplify));
            int passing = 0;
            Params bestRobust = null;
            double bestRobustScore = -1e9;
            for (Params p : cands) {
                boolean allPass = true;
                double normalScore = 0;
                for (String sc : codes(th)) {
                    Map<String, Object> r = Simulator.run(th, p, sc);
                    allPass &= (Boolean) r.get("passed");
                    if (sc.equals("normal")) normalScore = ((Number) r.get("score")).doubleValue();
                }
                if (allPass) {
                    passing++;
                    if (normalScore > bestRobustScore) { bestRobustScore = normalScore; bestRobust = p; }
                }
            }
            System.out.println("  全情境通过的稳健组合数: " + passing);
            if (bestRobust != null) {
                System.out.println("  稳健参考方案: " + bestRobust.toMap());
                for (String sc : codes(th)) System.out.println("  [" + sc + "] 稳健参考: " + line(th, bestRobust, sc));
            }
        }
    }

    static List<String> codes(Theme th) {
        return List.of("normal", th.scenarios.get(1).code(), th.scenarios.get(2).code());
    }

    static String line(Theme th, Params p, String sc) {
        Map<String, Object> r = Simulator.run(th, p, sc);
        Map<String, Object> m = (Map<String, Object>) r.get("metrics");
        return "浪费" + m.get("waste") + "(" + m.get("wasteReductionPct") + "%) 等待" + m.get("avgWaitMin") + "/" + m.get("maxWaitMin")
                + " 缺口" + m.get("unservedPct") + "% 成本" + m.get("cost") + "(" + m.get("costDeltaPct") + "%) 满意" + m.get("satisfactionPct")
                + " 通过=" + r.get("passed") + " 分=" + r.get("score");
    }

    private Calibrate() {}
}
