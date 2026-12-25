package com.godw.atlas.commonsvc;

import com.godw.atlas.core.Roles;

import java.util.LinkedHashMap;
import java.util.Map;

final class UserDao {
    private UserDao() {}

    static Map<String, Object> publicView(Map<String, Object> row) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", row.get("id"));
        m.put("username", row.get("username"));
        m.put("name", row.get("name"));
        m.put("role", row.get("role"));
        m.put("roleName", Roles.name((String) row.get("role")));
        m.put("className", row.get("class_name"));
        m.put("studentNo", row.get("student_no"));
        m.put("title", row.get("title"));
        return m;
    }
}
