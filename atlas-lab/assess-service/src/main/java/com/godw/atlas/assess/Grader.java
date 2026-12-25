package com.godw.atlas.assess;

import com.fasterxml.jackson.databind.JsonNode;
import com.godw.atlas.core.Json;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 本地评分器：不调用外部模型。开放题按要点组逐条核对（命中任意一个同义词即算命中），
 * 数值题按容差，单选题按正误。每道题的命中与遗漏都写进结果，教师可以逐条复核。
 */
final class Grader {
    static final String MODEL = "local-grader@1.0";

    static Map<String, Object> grade(JsonNode questions, JsonNode answers, JsonNode dimensions) {
        Map<String, List<Double>> dimScores = new LinkedHashMap<>();
        List<Map<String, Object>> results = new ArrayList<>();
        for (var q : questions) {
            String id = q.path("id").asText();
            String dim = q.path("dim").asText();
            String type = q.path("type").asText();
            String answer = answers.path(id).isNull() || answers.path(id).isMissingNode() ? "" : answers.path(id).asText().trim();
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("id", id);
            r.put("dim", dim);
            r.put("type", type);
            r.put("title", q.path("title").asText());
            r.put("answer", answer);
            double score;
            if (type.equals("text")) {
                List<Map<String, Object>> hits = new ArrayList<>();
                int hit = 0;
                for (var kp : q.path("keyPoints")) {
                    boolean found = false;
                    for (var w : kp.path("words")) {
                        if (answer.contains(w.asText())) { found = true; break; }
                    }
                    if (found) hit++;
                    Map<String, Object> h = new LinkedHashMap<>();
                    h.put("point", kp.path("point").asText());
                    h.put("hit", found);
                    h.put("words", kp.path("words"));
                    hits.add(h);
                }
                double lengthFactor = answer.isEmpty() ? 0 : answer.length() < 15 ? 0.6 : 1.0;
                score = (double) hit / hits.size() * lengthFactor;
                r.put("keyPoints", hits);
                r.put("note", answer.isEmpty() ? "未作答" : hit == hits.size() ? "要点全部命中" : "遗漏 " + (hits.size() - hit) + " 个要点");
            } else if (type.equals("number")) {
                double expected = q.path("expected").asDouble();
                double v;
                try {
                    v = Double.parseDouble(answer.replaceAll("[^0-9.]", ""));
                } catch (Exception e) {
                    v = -1;
                }
                if (v < 0) {
                    score = 0;
                    r.put("note", "未作答或不是数字");
                } else {
                    double ratio = v / expected;
                    if (ratio >= 0.9 && ratio <= 1.25) { score = 1; r.put("note", "在合理区间内（基准 ±15% 左右，可含少量余量）"); }
                    else if (ratio >= 0.75 && ratio < 1.5) { score = 0.5; r.put("note", "方向对但偏差较大"); }
                    else { score = 0; r.put("note", "与按系数推算的结果相差太远"); }
                }
                r.put("expected", Math.round(expected));
            } else {
                int picked = -1;
                try {
                    picked = answer.isEmpty() ? -1 : (int) Double.parseDouble(answer);
                } catch (Exception ignored) { }
                score = picked == q.path("correct").asInt() ? 1 : 0;
                r.put("picked", picked);
                r.put("correct", q.path("correct").asInt());
                r.put("note", answer.isEmpty() ? "未作答" : score == 1 ? "选择正确" : "选择了会让约束进一步恶化的动作");
            }
            r.put("score", Math.round(score * 100) / 100.0);
            dimScores.computeIfAbsent(dim, k -> new ArrayList<>()).add(score);
            results.add(r);
        }
        List<Map<String, Object>> dims = new ArrayList<>();
        double weighted = 0, weightSum = 0;
        for (var d : dimensions) {
            List<Double> s = dimScores.getOrDefault(d.path("code").asText(), List.of(0.0));
            double avg = s.stream().mapToDouble(Double::doubleValue).average().orElse(0);
            int level = level(avg);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("code", d.path("code").asText());
            m.put("name", d.path("name").asText());
            m.put("weight", d.path("weight").asDouble());
            m.put("score", Math.round(avg * 100) / 100.0);
            m.put("autoLevel", level);
            m.put("level", level);
            m.put("levelLabel", d.path("levels").size() >= level ? d.path("levels").get(level - 1).path("label").asText() : String.valueOf(level));
            m.put("descriptor", d.path("levels").size() >= level ? d.path("levels").get(level - 1).path("desc").asText() : "");
            dims.add(m);
            weighted += level * d.path("weight").asDouble();
            weightSum += d.path("weight").asDouble();
        }
        double overall = weightSum > 0 ? weighted / weightSum : 0;
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("gradedBy", MODEL);
        out.put("simulated", true);
        out.put("overall", Math.round(overall * 100) / 100.0);
        out.put("levelLabel", overall >= 3.5 ? "迁移自如" : overall >= 2.75 ? "熟练运用" : overall >= 2 ? "有意识但不稳" : "需要支持");
        out.put("dimensions", dims);
        out.put("questions", results);
        out.put("feedback", feedback(dims));
        return out;
    }

    static int level(double score) {
        return score >= 0.85 ? 4 : score >= 0.65 ? 3 : score >= 0.45 ? 2 : 1;
    }

    private static String feedback(List<Map<String, Object>> dims) {
        List<String> strong = new ArrayList<>(), weak = new ArrayList<>();
        for (Map<String, Object> d : dims) {
            int lv = (int) d.get("level");
            (lv >= 3 ? strong : weak).add(String.valueOf(d.get("name")));
        }
        StringBuilder sb = new StringBuilder();
        if (!strong.isEmpty()) sb.append("在新情境里，").append(String.join("、", strong)).append("表现稳定。");
        if (!weak.isEmpty()) sb.append(String.join("、", weak)).append("仍然是短板，建议在下一个挑战里优先练习。");
        return sb.toString();
    }

    private Grader() {}
}
