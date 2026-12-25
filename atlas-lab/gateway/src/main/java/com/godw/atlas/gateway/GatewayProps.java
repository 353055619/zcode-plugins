package com.godw.atlas.gateway;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "atlas.gateway")
public class GatewayProps {
    /** 轮询工服路由表的间隔（毫秒） */
    private long refreshMs = 5000;

    public long getRefreshMs() { return refreshMs; }
    public void setRefreshMs(long v) { this.refreshMs = v; }
}
