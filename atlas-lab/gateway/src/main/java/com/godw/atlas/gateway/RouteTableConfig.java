package com.godw.atlas.gateway;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
@EnableConfigurationProperties(GatewayProps.class)
public class RouteTableConfig {
    @Bean
    public RouteTable routeTable() {
        return new RouteTable();
    }
}
