package com.godw.atlas.commonsvc;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

/** 工服管理界面（admin-ui 构建产物）的入口：访问 /admin 时转发到静态首页，页面内用哈希路由。 */
@Controller
public class AdminPageController {
    @GetMapping({"/admin", "/admin/"})
    public String admin() {
        return "forward:/admin/index.html";
    }
}
