package com.godw.atlas.commonsvc;

import com.godw.atlas.core.ApiException;
import com.godw.atlas.core.ApiResult;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.Principal;
import com.godw.atlas.core.RequestIds;
import com.godw.atlas.core.TokenService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;

@RestController
public class AuthController {
    private final Db db;
    private final TokenService tokens;

    public AuthController(Db db, TokenService tokens) {
        this.db = db;
        this.tokens = tokens;
    }

    @PostMapping("/auth/login")
    public ApiResult<Map<String, Object>> login(@RequestBody Map<String, String> body, HttpServletRequest req) {
        String username = body.get("username");
        String password = body.get("password");
        if (username == null || username.isBlank() || password == null) {
            throw ApiException.badRequest("请输入账号和密码");
        }
        Map<String, Object> u = db.one("SELECT * FROM app_user WHERE username = ?", username.trim());
        if (u == null || !Passwords.hash(password, (String) u.get("salt")).equals(u.get("password_hash"))) {
            throw new ApiException(401, "BAD_CREDENTIALS", "账号或密码不正确");
        }
        Principal p = new Principal((String) u.get("id"), (String) u.get("name"), (String) u.get("role"));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("token", tokens.issue(p));
        out.put("user", UserDao.publicView(u));
        return ApiResult.ok(out, RequestIds.existing(req));
    }

    @GetMapping("/auth/me")
    public ApiResult<Map<String, Object>> me(HttpServletRequest req) {
        Principal p = Principal.of(req);
        Map<String, Object> u = db.one("SELECT * FROM app_user WHERE id = ?", p.userId());
        if (u == null) throw ApiException.notFound("账号不存在");
        return ApiResult.ok(UserDao.publicView(u), RequestIds.existing(req));
    }
}
