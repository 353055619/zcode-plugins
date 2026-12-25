package com.godw.atlas.commonsvc;

import com.godw.atlas.core.ApiException;
import com.godw.atlas.core.ApiResult;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.Ids;
import com.godw.atlas.core.Principal;
import com.godw.atlas.core.RequestIds;
import com.godw.atlas.core.RequireRole;
import com.godw.atlas.core.Roles;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

@RestController
public class UserController {
    private static final List<String> ROLES = List.of(Roles.STUDENT, Roles.TEACHER, Roles.ADMIN);
    private final Db db;

    public UserController(Db db) {
        this.db = db;
    }

    @GetMapping("/users")
    @RequireRole(Roles.ADMIN)
    public ApiResult<List<Map<String, Object>>> all(HttpServletRequest req) {
        return ApiResult.ok(db.list("SELECT * FROM app_user ORDER BY role, created_at").stream().map(UserDao::publicView).toList(), RequestIds.existing(req));
    }

    /** 工服管理界面：新增演示账号。 */
    @PostMapping("/users")
    @RequireRole(Roles.ADMIN)
    public ApiResult<Map<String, Object>> create(@RequestBody Map<String, Object> body, HttpServletRequest req) {
        String username = text(body, "username");
        if (!username.matches("[A-Za-z0-9_]{3,32}")) throw ApiException.badRequest("登录名需为 3–32 位英文、数字或下划线");
        if (db.one("SELECT id FROM app_user WHERE username = ?", username) != null) throw ApiException.badRequest("登录名 " + username + " 已被占用");
        String role = text(body, "role");
        if (!ROLES.contains(role)) throw ApiException.badRequest("角色只能是学生、教师或管理员");
        String password = text(body, "password");
        if (password.length() < 6) throw ApiException.badRequest("初始密码至少 6 位");
        String name = text(body, "name");
        if (name.isEmpty()) throw ApiException.badRequest("请填写姓名");
        String id = Ids.newId("student".equals(role) ? "s" : "teacher".equals(role) ? "t" : "adm");
        String salt = Passwords.salt();
        db.exec("INSERT INTO app_user (id, username, password_hash, salt, name, role, class_name, student_no, title, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
                id, username, Passwords.hash(password, salt), salt, name, role, blank(body.get("className")), blank(body.get("studentNo")), blank(body.get("title")), System.currentTimeMillis());
        return ApiResult.ok(UserDao.publicView(db.one("SELECT * FROM app_user WHERE id = ?", id)), RequestIds.existing(req));
    }

    /** 工服管理界面：改姓名、角色、班级；带了 password 就重置密码。管理员不能把自己的角色降级，避免锁在控制台外。 */
    @PutMapping("/users/{id}")
    @RequireRole(Roles.ADMIN)
    public ApiResult<Map<String, Object>> update(@PathVariable String id, @RequestBody Map<String, Object> body, Principal me, HttpServletRequest req) {
        Map<String, Object> row = db.one("SELECT * FROM app_user WHERE id = ?", id);
        if (row == null) throw ApiException.notFound("账号不存在");
        String role = body.get("role") == null ? (String) row.get("role") : text(body, "role");
        if (!ROLES.contains(role)) throw ApiException.badRequest("角色只能是学生、教师或管理员");
        if (id.equals(me.userId()) && !"admin".equals(role)) throw ApiException.badRequest("不能修改自己的角色");
        String name = body.get("name") == null ? (String) row.get("name") : text(body, "name");
        if (name.isEmpty()) throw ApiException.badRequest("姓名不能为空");
        String password = body.get("password") == null ? "" : text(body, "password");
        db.exec("UPDATE app_user SET name = ?, role = ?, class_name = ?, student_no = ?, title = ?, password_hash = ?, salt = ? WHERE id = ?",
                name, role, blank(body.get("className")), blank(body.get("studentNo")), blank(body.get("title")),
                password.isEmpty() ? row.get("password_hash") : Passwords.hash(password, (String) row.get("salt")), row.get("salt"), id);
        return ApiResult.ok(UserDao.publicView(db.one("SELECT * FROM app_user WHERE id = ?", id)), RequestIds.existing(req));
    }

    private static String text(Map<String, Object> body, String key) {
        Object v = body.get(key);
        return v == null ? "" : String.valueOf(v).trim();
    }

    private static String blank(Object v) {
        if (v == null) return null;
        String s = String.valueOf(v).trim();
        return s.isEmpty() ? null : s;
    }

    /** 教师下发干预时需要班级学生名单。 */
    @GetMapping("/users/students")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<List<Map<String, Object>>> students(HttpServletRequest req) {
        return ApiResult.ok(db.list("SELECT * FROM app_user WHERE role = 'student' ORDER BY class_name, student_no").stream().map(UserDao::publicView).toList(), RequestIds.existing(req));
    }

    /** 供网关与业务服务展示对方姓名（任意登录用户可读）。 */
    @GetMapping("/users/directory")
    public ApiResult<List<Map<String, Object>>> directory(HttpServletRequest req) {
        return ApiResult.ok(db.list("SELECT id, name, role, class_name, title FROM app_user ORDER BY role, created_at").stream()
                .map(r -> {
                    Map<String, Object> m = new java.util.LinkedHashMap<>();
                    m.put("id", r.get("id"));
                    m.put("name", r.get("name"));
                    m.put("role", r.get("role"));
                    m.put("roleName", Roles.name((String) r.get("role")));
                    m.put("className", r.get("class_name"));
                    m.put("title", r.get("title"));
                    return m;
                }).toList(), RequestIds.existing(req));
    }
}
