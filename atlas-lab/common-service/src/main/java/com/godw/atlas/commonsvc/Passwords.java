package com.godw.atlas.commonsvc;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HexFormat;

public final class Passwords {
    private static final SecureRandom RND = new SecureRandom();

    public static String salt() {
        byte[] b = new byte[8];
        RND.nextBytes(b);
        return HexFormat.of().formatHex(b);
    }

    public static String hash(String password, String salt) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(md.digest((salt + ":" + password).getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private Passwords() {}
}
