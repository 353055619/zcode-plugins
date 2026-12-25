package com.godw.atlas.core;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.security.SecureRandom;

public final class RequestIds {
    public static final String HEADER = "X-Request-Id";
    private static final SecureRandom RND = new SecureRandom();

    /** 沿用上游传入的请求 ID，没有则新生成。 */
    public static String ensure(HttpServletRequest req) {
        String id = req.getHeader(HEADER);
        return id == null || id.isBlank() ? newId() : id;
    }

    public static String existing(HttpServletRequest req) {
        if (req == null) return null;
        String id = req.getHeader(HEADER);
        return id == null || id.isBlank() ? null : id;
    }

    public static String newId() {
        return "req-" + Long.toUnsignedString(System.currentTimeMillis(), 36) + "-" + Long.toUnsignedString(RND.nextLong(), 36).substring(0, 7);
    }

    /** 当前线程正在处理的请求 ID（服务间调用时透传）。 */
    public static String current() {
        if (RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes a) {
            return existing(a.getRequest());
        }
        return null;
    }

    public static void put(HttpServletResponse resp, String id) {
        if (id != null) resp.setHeader(HEADER, id);
    }
}
