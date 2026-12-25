package com.godw.atlas.gateway;

import com.godw.atlas.core.AtlasProps;
import com.godw.atlas.core.Interceptors;
import com.godw.atlas.core.TokenService;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
public class WebConfig implements WebMvcConfigurer {
    private final TokenService tokens;
    private final AtlasProps props;

    public WebConfig(TokenService tokens, AtlasProps props) {
        this.tokens = tokens;
        this.props = props;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        Interceptors.auth(registry, tokens, "/gateway/health", "/gateway/routes", "/gateway/routes/lookup", "/error");
        Interceptors.internal(registry, props.getInternalToken());
    }

    @Override
    public void addCorsMappings(CorsRegistry registry) {
        // 仅本机实验环境：允许直接从浏览器跨域访问网关（前端默认走同源代理）
        registry.addMapping("/api/**").allowedOriginPatterns("*").allowedMethods("*").allowedHeaders("*").exposedHeaders("X-Request-Id");
        registry.addMapping("/gateway/**").allowedOriginPatterns("*").allowedMethods("*").allowedHeaders("*").exposedHeaders("X-Request-Id");
    }
}
