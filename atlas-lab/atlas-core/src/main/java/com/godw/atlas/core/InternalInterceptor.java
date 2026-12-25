package com.godw.atlas.core;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.servlet.HandlerInterceptor;

/** 服务间 /internal/** 接口只接受携带内部口令的调用。 */
public class InternalInterceptor implements HandlerInterceptor {
    private final String token;

    public InternalInterceptor(String token) {
        this.token = token;
    }

    @Override
    public boolean preHandle(HttpServletRequest req, HttpServletResponse resp, Object handler) {
        String given = req.getHeader("X-Internal-Token");
        if (given == null || !given.equals(token)) {
            GlobalExceptionHandler.writeError(resp, 401, "UNAUTHORIZED", "内部接口需要服务口令", RequestIds.existing(req));
            return false;
        }
        return true;
    }
}
