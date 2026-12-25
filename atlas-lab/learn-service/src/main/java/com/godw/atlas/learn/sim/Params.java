package com.godw.atlas.learn.sim;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 学生在沙盘里调节的七个策略参数。 */
public record Params(String forecast, double ratio, double buffer, int batches, double surgeReserve, double serviceInvest, double simplify) {
    public static final List<String> FORECASTS = List.of("fixed", "rolling", "realtime");

    public static Params fromMap(Map<String, Object> m) {
        if (m == null) return null;
        String f = str(m.get("forecast"), "fixed");
        if (!FORECASTS.contains(f)) f = "fixed";
        return new Params(f,
                num(m.get("ratio"), 1.12, 0.70, 1.25),
                num(m.get("buffer"), 0.08, 0.0, 0.30),
                (int) Math.round(num(m.get("batches"), 1, 1, 6)),
                num(m.get("surgeReserve"), 0, 0, 0.30),
                num(m.get("serviceInvest"), 0, 0, 0.40),
                num(m.get("simplify"), 0, 0, 0.40));
    }

    public Map<String, Object> toMap() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("forecast", forecast);
        m.put("ratio", ratio);
        m.put("buffer", buffer);
        m.put("batches", batches);
        m.put("surgeReserve", surgeReserve);
        m.put("serviceInvest", serviceInvest);
        m.put("simplify", simplify);
        return m;
    }

    /** 另一份参数里非 null 的字段覆盖本参数。 */
    public Params merge(Map<String, Object> patch) {
        Map<String, Object> m = toMap();
        if (patch != null) patch.forEach((k, v) -> { if (v != null) m.put(k, v); });
        return fromMap(m);
    }

    public boolean sameAs(Params o) {
        return o != null && forecast.equals(o.forecast) && Math.abs(ratio - o.ratio) < 1e-9 && Math.abs(buffer - o.buffer) < 1e-9
                && batches == o.batches && Math.abs(surgeReserve - o.surgeReserve) < 1e-9
                && Math.abs(serviceInvest - o.serviceInvest) < 1e-9 && Math.abs(simplify - o.simplify) < 1e-9;
    }

    private static double num(Object v, double def, double min, double max) {
        if (v == null) return def;
        try {
            double d = Double.parseDouble(String.valueOf(v));
            return Math.max(min, Math.min(max, d));
        } catch (NumberFormatException e) {
            return def;
        }
    }

    private static String str(Object v, String def) {
        return v == null || String.valueOf(v).isBlank() ? def : String.valueOf(v).trim();
    }
}
