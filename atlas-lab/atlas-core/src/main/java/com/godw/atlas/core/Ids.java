package com.godw.atlas.core;

import java.security.SecureRandom;

public final class Ids {
    private static final SecureRandom RND = new SecureRandom();

    /** 生成带业务前缀的短 ID，例如 prj_k3x9q2m7。 */
    public static String newId(String prefix) {
        String alphabet = "0123456789abcdefghjkmnpqrstuvwxyz";
        StringBuilder sb = new StringBuilder(prefix).append('_');
        for (int i = 0; i < 8; i++) sb.append(alphabet.charAt(RND.nextInt(alphabet.length())));
        return sb.toString();
    }

    private Ids() {}
}
