package com.godw.atlas.gateway;

import com.godw.atlas.core.AtlasProps;
import com.godw.atlas.core.TokenService;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;

@Configuration
public class GatewayFilterConfig {
    @Bean
    public FilterRegistrationBean<ProxyFilter> proxyFilter(RouteTable table, AtlasProps props, TokenService tokens, AccessLogService accessLog) {
        FilterRegistrationBean<ProxyFilter> reg = new FilterRegistrationBean<>(new ProxyFilter(table, props, tokens, accessLog));
        reg.setOrder(Ordered.HIGHEST_PRECEDENCE + 1);
        reg.setUrlPatterns(java.util.List.of("/*"));
        reg.setName("proxyFilter");
        return reg;
    }
}
