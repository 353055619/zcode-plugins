package com.godw.atlas.core;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
@EnableConfigurationProperties(AtlasProps.class)
public class CoreConfig {
    @Bean
    public TokenService tokenService(AtlasProps props) {
        return new TokenService(props.getAuthSecret(), props.getTokenTtlSeconds());
    }

    @Bean
    public org.springframework.boot.web.servlet.FilterRegistrationBean<RequestIdFilter> requestIdFilter() {
        var reg = new org.springframework.boot.web.servlet.FilterRegistrationBean<>(new RequestIdFilter());
        reg.setOrder(org.springframework.core.Ordered.HIGHEST_PRECEDENCE);
        reg.setUrlPatterns(java.util.List.of("/*"));
        return reg;
    }

    @Bean
    public Db db(JdbcTemplate jdbc) {
        return new Db(jdbc);
    }

    @Bean
    public RpcClient rpcClient(AtlasProps props) {
        return new RpcClient(props.getInternalToken());
    }
}
