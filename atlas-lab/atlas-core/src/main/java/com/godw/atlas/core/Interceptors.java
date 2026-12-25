package com.godw.atlas.core;

import org.springframework.web.servlet.config.annotation.InterceptorRegistry;

public final class Interceptors {
    /** 所有接口默认需要登录，publicPaths 例外。 */
    public static void auth(InterceptorRegistry registry, TokenService tokens, String... publicPaths) {
        registry.addInterceptor(new AuthInterceptor(tokens))
                .addPathPatterns("/**")
                .excludePathPatterns(publicPaths)
                .excludePathPatterns("/actuator/**", "/internal/**", "/error");
    }

    public static void internal(InterceptorRegistry registry, String internalToken) {
        registry.addInterceptor(new InternalInterceptor(internalToken)).addPathPatterns("/internal/**");
    }

    private Interceptors() {}
}
