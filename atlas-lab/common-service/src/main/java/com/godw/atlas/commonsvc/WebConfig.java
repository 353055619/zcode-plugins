package com.godw.atlas.commonsvc;

import com.godw.atlas.core.AtlasProps;
import com.godw.atlas.core.Interceptors;
import com.godw.atlas.core.TokenService;
import org.springframework.context.annotation.Configuration;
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
        Interceptors.auth(registry, tokens, "/auth/login", "/admin", "/admin/**", "/", "/error");
        Interceptors.internal(registry, props.getInternalToken());
    }
}
