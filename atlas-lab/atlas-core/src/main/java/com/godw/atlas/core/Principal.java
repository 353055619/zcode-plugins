package com.godw.atlas.core;

import jakarta.servlet.http.HttpServletRequest;

/** 当前登录主体，由令牌解析而来，业务服务据此做角色校验。 */
public record Principal(String userId, String name, String role) {

    public boolean hasAnyRole(String... roles) {
        for (String r : roles) {
            if (r.equals(role)) return true;
        }
        return false;
    }

    public static Principal of(HttpServletRequest req) {
        return (Principal) req.getAttribute(AuthInterceptor.ATTR_PRINCIPAL);
    }
}
