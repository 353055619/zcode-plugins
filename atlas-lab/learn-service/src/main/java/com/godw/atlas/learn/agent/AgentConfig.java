package com.godw.atlas.learn.agent;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "atlas.agent")
public class AgentConfig {
    /** local（默认）或 remote */
    private String backend = "local";
    private String remoteUrl = "";
    private String remoteModel = "";
    private String remoteApiKey = "";

    public String getBackend() { return backend; }
    public void setBackend(String v) { this.backend = v; }
    public String getRemoteUrl() { return remoteUrl; }
    public void setRemoteUrl(String v) { this.remoteUrl = v; }
    public String getRemoteModel() { return remoteModel; }
    public void setRemoteModel(String v) { this.remoteModel = v; }
    public String getRemoteApiKey() { return remoteApiKey; }
    public void setRemoteApiKey(String v) { this.remoteApiKey = v; }

    public boolean remote() {
        return "remote".equalsIgnoreCase(backend) && !remoteUrl.isBlank() && !remoteApiKey.isBlank();
    }
}
