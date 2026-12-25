package com.godw.atlas.gateway;

import com.godw.atlas.core.AtlasProps;
import com.godw.atlas.core.GlobalExceptionHandler;
import com.godw.atlas.core.Json;
import com.godw.atlas.core.Principal;
import com.godw.atlas.core.RequestIds;
import com.godw.atlas.core.TokenService;
import com.godw.atlas.gateway.RouteTable.Match;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Enumeration;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;

/**
 * 真实转发：命中路由的请求原样转发到目标服务（目标地址只来自网关自己的已知服务配置），
 * 请求 ID 贯穿全程并写入访问日志；未命中路由的请求交给网关自己的控制器。
 */
public class ProxyFilter extends OncePerRequestFilter {
    private static final Logger log = LoggerFactory.getLogger(ProxyFilter.class);
    /** 网关只会把请求发往这几个本项目已知服务 */
    public static final List<String> KNOWN_TARGETS = List.of("common", "learn", "assess");
    private static final Set<String> HOP_BY_HOP = Set.of("host", "connection", "content-length", "transfer-encoding", "keep-alive",
            "upgrade", "te", "trailer", "expect", "proxy-authorization", "proxy-authenticate", "x-request-id",
            "x-forwarded-for", "x-forwarded-proto", "x-user-id", "x-user-role");

    private final RouteTable table;
    private final AtlasProps props;
    private final TokenService tokens;
    private final AccessLogService accessLog;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();

    public ProxyFilter(RouteTable table, AtlasProps props, TokenService tokens, AccessLogService accessLog) {
        this.table = table;
        this.props = props;
        this.tokens = tokens;
        this.accessLog = accessLog;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String p = request.getRequestURI();
        return p.startsWith("/gateway/") || p.startsWith("/actuator/") || p.equals("/error") || p.equals("/favicon.ico");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse resp, FilterChain chain) throws ServletException, IOException {
        String path = req.getRequestURI();
        Optional<Match> matched = table.match(path);
        if (matched.isEmpty()) {
            chain.doFilter(req, resp);
            return;
        }
        Match m = matched.get();
        String requestId = RequestIds.ensure(req);
        resp.setHeader(RequestIds.HEADER, requestId);
        long start = System.nanoTime();
        String method = req.getMethod();
        String tpl = AccessLogService.template(path);

        Principal p = tokens.parse(AuthSupport.token(req));
        if (p == null && !isPublic(method, path)) {
            GlobalExceptionHandler.writeError(resp, 401, "UNAUTHORIZED", "请先登录", requestId);
            accessLog.record(new AccessLogService.Entry(requestId, method, path, m.rule().id(), m.rule().targetService(), null, null, 401, elapsed(start), "unauthorized"));
            return;
        }
        String targetBase = KNOWN_TARGETS.contains(m.rule().targetService()) ? props.getServices().get(m.rule().targetService()) : null;
        if (targetBase == null) {
            writeBad(resp, requestId, 502, "路由目标不在网关已知服务内：" + m.rule().targetService());
            accessLog.record(new AccessLogService.Entry(requestId, method, path, m.rule().id(), m.rule().targetService(), p == null ? null : p.userId(), p == null ? null : p.role(), 502, elapsed(start), "unknown-target"));
            return;
        }
        try {
            String url = targetBase.replaceAll("/+$", "") + m.targetPath() + (req.getQueryString() == null ? "" : "?" + req.getQueryString());
            byte[] body = req.getInputStream().readAllBytes();
            HttpRequest.Builder hb = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(60))
                    .header(RequestIds.HEADER, requestId)
                    .header("X-Forwarded-For", req.getRemoteAddr())
                    .header("X-Forwarded-Proto", req.getScheme());
            if (p != null) {
                hb.header("X-User-Id", p.userId());
                hb.header("X-User-Role", p.role());
            }
            copyHeaders(req, hb);
            hb.method(method, body.length == 0 ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofByteArray(body));
            HttpResponse<byte[]> r = http.send(hb.build(), HttpResponse.BodyHandlers.ofByteArray());
            resp.setStatus(r.statusCode());
            r.headers().map().forEach((name, values) -> {
                String n = name.toLowerCase(Locale.ROOT);
                if (HOP_BY_HOP.contains(n)) return;
                for (String v : values) resp.addHeader(name, v);
            });
            resp.setHeader(RequestIds.HEADER, requestId);
            resp.getOutputStream().write(r.body());
            accessLog.record(new AccessLogService.Entry(requestId, method, path, m.rule().id(), m.rule().targetService(), p == null ? null : p.userId(), p == null ? null : p.role(), r.statusCode(), elapsed(start), null));
        } catch (Exception e) {
            String svc = m.rule().targetService();
            writeBad(resp, requestId, 502, "服务 " + svc + " 暂时无法访问（" + e.getClass().getSimpleName() + "），请稍后重试");
            accessLog.record(new AccessLogService.Entry(requestId, method, path, m.rule().id(), svc, p == null ? null : p.userId(), p == null ? null : p.role(), 502, elapsed(start), e.getClass().getSimpleName()));
        }
    }

    private void copyHeaders(HttpServletRequest req, HttpRequest.Builder hb) {
        Enumeration<String> names = req.getHeaderNames();
        while (names.hasMoreElements()) {
            String name = names.nextElement();
            if (HOP_BY_HOP.contains(name.toLowerCase(Locale.ROOT))) continue;
            Enumeration<String> values = req.getHeaders(name);
            while (values.hasMoreElements()) hb.header(name, values.nextElement());
        }
    }

    private void writeBad(HttpServletResponse resp, String requestId, int status, String message) throws IOException {
        GlobalExceptionHandler.writeError(resp, status, "BAD_GATEWAY", message, requestId);
    }

    private static long elapsed(long startNanos) {
        return (System.nanoTime() - startNanos) / 1_000_000;
    }

    /** 无需登录即可经网关访问的接口（按路径后缀判断，改路由前缀后依然成立）。 */
    static boolean isPublic(String method, String path) {
        return path.endsWith("/auth/login") || path.endsWith("/credentials/verify") || path.endsWith("/healthz");
    }

    static final class AuthSupport {
        static String token(HttpServletRequest req) {
            String h = req.getHeader("Authorization");
            if (h != null && h.startsWith("Bearer ")) return h.substring(7).trim();
            String t = req.getHeader("X-Auth-Token");
            return t == null ? null : t.trim();
        }
    }
}
