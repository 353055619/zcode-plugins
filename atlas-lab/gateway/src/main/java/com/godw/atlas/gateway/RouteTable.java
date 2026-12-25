package com.godw.atlas.gateway;

import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;

/** 网关内存中的路由表快照，由工服轮询刷新后整体替换。 */
public class RouteTable {
    public record Rule(String id, String name, String prefix, String targetService, boolean stripPrefix, int sortOrder) {}

    public record Snapshot(long version, long loadedAt, List<Rule> rules, String source) {}

    public record Match(Rule rule, String targetPath) {}

    private final AtomicReference<Snapshot> current = new AtomicReference<>(new Snapshot(-1, 0, List.of(), "none"));
    private volatile String lastError;
    private volatile long lastAttempt;
    private volatile long lastVersionSeen = -1;

    public Snapshot current() {
        return current.get();
    }

    public void replace(Snapshot s) {
        lastVersionSeen = s.version();
        current.set(s);
    }

    public String lastError() { return lastError; }
    public long lastAttempt() { return lastAttempt; }
    public long lastVersionSeen() { return lastVersionSeen; }

    public void markAttempt(String error) {
        this.lastAttempt = System.currentTimeMillis();
        this.lastError = error;
    }

    /** 按最长前缀匹配；规则已按前缀长度降序排列。 */
    public Optional<Match> match(String path) {
        for (Rule r : current.get().rules()) {
            if (path.equals(r.prefix()) || path.startsWith(r.prefix() + "/")) {
                String rest = r.stripPrefix() ? path.substring(r.prefix().length()) : path;
                return Optional.of(new Match(r, rest.isEmpty() ? "/" : rest));
            }
        }
        return Optional.empty();
    }
}
