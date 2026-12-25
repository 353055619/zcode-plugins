package com.godw.atlas.core;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;

/** 解析令牌并按 @RequireRole 做后端角色校验。 */
public class AuthInterceptor implements HandlerInterceptor {
    public static final String ATTR_PRINCIPAL = "atlas.principal";
    private final TokenService tokens;

    public AuthInterceptor(TokenService tokens) {
        this.tokens = tokens;
    }

    @Override
    public boolean preHandle(HttpServletRequest req, HttpServletResponse resp, Object handler) {
        if (!(handler instanceof HandlerMethod hm)) return true;
        String token = extract(req);
        Principal p = token == null ? null : tokens.parse(token);
        if (p == null) {
            GlobalExceptionHandler.writeError(resp, 401, "UNAUTHORIZED", "请先登录", RequestIds.existing(req));
            return false;
        }
        req.setAttribute(ATTR_PRINCIPAL, p);
        RequireRole rr = hm.getMethodAnnotation(RequireRole.class);
        if (rr == null) rr = hm.getBeanType().getAnnotation(RequireRole.class);
        if (rr != null && !p.hasAnyRole(rr.value())) {
            GlobalExceptionHandler.writeError(resp, 403, "FORBIDDEN",
                    "当前身份（" + Roles.name(p.role()) + "）无权执行此操作", RequestIds.existing(req));
            return false;
        }
        return true;
    }

    public static String extract(HttpServletRequest req) {
        String h = req.getHeader("Authorization");
        if (h != null && h.startsWith("Bearer ")) return h.substring(7).trim();
        String t = req.getHeader("X-Auth-Token");
        return t == null ? null : t.trim();
    }
}
