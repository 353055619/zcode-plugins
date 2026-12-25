package com.godw.atlas.core;

import java.util.Map;

public final class Roles {
    public static final String STUDENT = "student";
    public static final String TEACHER = "teacher";
    public static final String ADMIN = "admin";

    private static final Map<String, String> NAMES = Map.of(
            STUDENT, "学生", TEACHER, "教师", ADMIN, "管理员");

    public static String name(String role) {
        return NAMES.getOrDefault(role, role);
    }

    private Roles() {}
}
