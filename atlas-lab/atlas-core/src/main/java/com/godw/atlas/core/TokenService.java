package com.godw.atlas.core;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.Base64;

/**
 * 轻量签名令牌：base64(payload).base64(hmac)。网关与各业务服务用同一密钥各自验签，
 * 因此绕过网关直连业务端口同样会被拦下。
 */
public class TokenService {
    private static final ObjectMapper OM = new ObjectMapper();
    private final byte[] secret;
    private final long ttlSeconds;

    public TokenService(String secret, long ttlSeconds) {
        this.secret = secret.getBytes(StandardCharsets.UTF_8);
        this.ttlSeconds = ttlSeconds;
    }

    public String issue(Principal p) {
        ObjectNode n = OM.createObjectNode();
        n.put("uid", p.userId());
        n.put("name", p.name());
        n.put("role", p.role());
        n.put("exp", Instant.now().getEpochSecond() + ttlSeconds);
        byte[] payload = n.toString().getBytes(StandardCharsets.UTF_8);
        return enc(payload) + "." + enc(hmac(payload));
    }

    /** 签名或有效期不合法时返回 null。 */
    public Principal parse(String token) {
        if (token == null) return null;
        int i = token.lastIndexOf('.');
        if (i <= 0) return null;
        try {
            byte[] payload = dec(token.substring(0, i));
            byte[] sig = dec(token.substring(i + 1));
            if (!MessageDigest.isEqual(sig, hmac(payload))) return null;
            JsonNode n = OM.readTree(payload);
            if (n.path("exp").asLong() < Instant.now().getEpochSecond()) return null;
            String uid = n.path("uid").asText(null);
            String role = n.path("role").asText(null);
            if (uid == null || role == null) return null;
            return new Principal(uid, n.path("name").asText(""), role);
        } catch (Exception e) {
            return null;
        }
    }

    private byte[] hmac(byte[] data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            return mac.doFinal(data);
        } catch (Exception e) {
            throw new IllegalStateException("HMAC 初始化失败", e);
        }
    }

    private static String enc(byte[] b) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(b);
    }

    private static byte[] dec(String s) {
        return Base64.getUrlDecoder().decode(s);
    }
}
