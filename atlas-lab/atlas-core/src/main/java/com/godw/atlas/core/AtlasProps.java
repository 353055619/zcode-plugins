package com.godw.atlas.core;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.util.LinkedHashMap;
import java.util.Map;

/** 所有服务共用的 atlas.* 配置项。 */
@ConfigurationProperties(prefix = "atlas")
public class AtlasProps {
    /** 令牌签名密钥，生产环境用环境变量 ATLAS_AUTH_SECRET 覆盖 */
    private String authSecret = "atlas-lab-dev-secret-change-me";
    private long tokenTtlSeconds = 7 * 24 * 3600;
    /** 服务间内部调用的口令 */
    private String internalToken = "atlas-lab-internal-token";
    /** 本服务的数据目录（H2 文件所在） */
    private String dataDir = "./data";
    /** 已知服务的地址，key 为服务名 */
    private Map<String, String> services = new LinkedHashMap<>();

    public String getAuthSecret() { return authSecret; }
    public void setAuthSecret(String v) { this.authSecret = v; }
    public long getTokenTtlSeconds() { return tokenTtlSeconds; }
    public void setTokenTtlSeconds(long v) { this.tokenTtlSeconds = v; }
    public String getInternalToken() { return internalToken; }
    public void setInternalToken(String v) { this.internalToken = v; }
    public String getDataDir() { return dataDir; }
    public void setDataDir(String v) { this.dataDir = v; }
    public Map<String, String> getServices() { return services; }
    public void setServices(Map<String, String> v) { this.services = v; }

    public String serviceUrl(String name) {
        String u = services.get(name);
        if (u == null) throw new IllegalStateException("未配置服务地址: atlas.services." + name);
        return u.replaceAll("/+$", "");
    }
}
