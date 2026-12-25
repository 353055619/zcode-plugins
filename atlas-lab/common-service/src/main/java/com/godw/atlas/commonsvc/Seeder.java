package com.godw.atlas.commonsvc;

import com.godw.atlas.core.Db;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

/** 数据库为空时写入演示账号、初始路由表与数据字典（均为合成数据）。 */
@Component
public class Seeder implements ApplicationRunner {
    private final Db db;

    public Seeder(Db db) {
        this.db = db;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (db.count("SELECT COUNT(*) FROM app_user") == 0) seedUsers();
        if (db.count("SELECT COUNT(*) FROM gateway_route") == 0) seedRoutes();
        if (db.count("SELECT COUNT(*) FROM dict_type") == 0) seedDicts();
    }

    private void seedUsers() {
        long now = System.currentTimeMillis();
        user("s1", "student", "student123", "李明", "student", "计科2401", "2024010101", null, now);
        user("s2", "student2", "student2", "赵雨桐", "student", "软件2402", "2024020215", null, now + 1);
        user("s3", "student3", "student3", "陈浩", "student", "计科2401", "2024010118", null, now + 2);
        user("s4", "student4", "student4", "孙倩", "student", "大数据2401", "2024030207", null, now + 3);
        user("t1", "teacher", "teacher123", "王慧", "teacher", null, null, "计算机学院 · 实践教学", now + 4);
        user("t2", "teacher2", "teacher2", "刘洋", "teacher", null, null, "计算机学院 · 学习科学", now + 5);
        user("adm", "admin", "admin123", "平台管理员", "admin", null, null, "工服控制台", now + 6);
    }

    private void user(String id, String username, String password, String name, String role, String className, String studentNo, String title, long ts) {
        String salt = Passwords.salt();
        db.exec("INSERT INTO app_user (id, username, password_hash, salt, name, role, class_name, student_no, title, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
                id, username, Passwords.hash(password, salt), salt, name, role, className, studentNo, title, ts);
    }

    private void seedRoutes() {
        long now = System.currentTimeMillis();
        route("rt_common", "账号与数据字典", "/api/common", "common", 10, "登录、当前用户、数据字典", now);
        route("rt_learn", "学习任务与智能协作", "/api/learn", "learn", 20, "挑战、项目、假设、Agent 协作、沙盘实验、今日任务", now + 1);
        route("rt_assess", "实践评估与能力档案", "/api/assess", "assess", 30, "量规、诊断、作品评审、答辩、误区与干预、能力凭证", now + 2);
        db.exec("MERGE INTO config_state (k, v, updated_at) KEY (k) VALUES ('route_version', '3', ?)", now);
    }

    private void route(String id, String name, String prefix, String target, int sort, String remark, long ts) {
        db.exec("INSERT INTO gateway_route (id, name, prefix, target_service, strip_prefix, enabled, sort_order, remark, updated_at) VALUES (?,?,?,?,TRUE,TRUE,?,?,?)",
                id, name, prefix, target, sort, remark, ts);
    }

    private void seedDicts() {
        long now = System.currentTimeMillis();
        type("challenge.status", "挑战状态", "挑战在大厅中的生命周期", 1, now);
        items("challenge.status", new String[][]{{"draft", "草稿", "gray"}, {"published", "开放领取", "green"}, {"archived", "已归档", "gray"}});
        type("challenge.theme", "挑战主题", "可运行的沙盘主题", 2, now);
        items("challenge.theme", new String[][]{{"canteen", "校园食堂", "orange"}, {"library", "图书馆座位", "blue"}, {"hotwater", "宿舍热水", "teal"}});
        type("challenge.level", "挑战难度", "", 3, now);
        items("challenge.level", new String[][]{{"intro", "入门", "green"}, {"basic", "进阶", "blue"}, {"advanced", "挑战", "red"}});
        type("project.status", "项目阶段", "学生挑战项目所处的阶段", 4, now);
        items("project.status", new String[][]{{"claimed", "已领取", "gray"}, {"diagnosing", "诊断中", "blue"}, {"active", "进行中", "blue"},
                {"submitted", "待评审", "purple"}, {"returned", "已退回", "red"}, {"reviewed", "评审通过", "green"},
                {"defending", "答辩中", "orange"}, {"credentialed", "已签发", "green"}});
        type("task.kind", "任务类型", "今日任务与项目任务分类", 5, now);
        items("task.kind", new String[][]{{"claim", "领取挑战", "gray"}, {"diagnostic", "起点诊断", "purple"}, {"hypothesis", "提出假设", "blue"},
                {"delegate", "委托分析", "orange"}, {"sandbox", "沙盘实验", "teal"}, {"plan", "制定方案", "blue"},
                {"submit", "提交作品", "purple"}, {"revise", "修改重交", "red"}, {"defense", "新情境答辩", "orange"},
                {"micro", "教师微任务", "red"}, {"profile", "能力档案", "green"}});
        type("agent.role", "Agent 角色", "学生可委托的本地模拟 Agent", 6, now);
        items("agent.role", new String[][]{{"researcher", "研究员", "blue"}, {"questioner", "质疑者", "red"}, {"strategist", "策略师", "orange"}});
        type("verdict", "裁决", "学生对 Agent 产出的处理", 7, now);
        items("verdict", new String[][]{{"adopted", "采纳", "green"}, {"rejected", "驳回", "gray"}, {"pending", "待裁决", "orange"}});
        type("misconception", "学习误区", "系统从学生关键判断里识别的误区", 8, now);
        items("misconception", new String[][]{{"blind-adopt", "未验证即采纳", "red"}, {"surface-trust", "只看表面数据", "red"},
                {"vague-hypothesis", "假设不可度量", "orange"}, {"constraint-blind", "忽视约束冲突", "orange"}, {"stubborn-reject", "无据驳回反例", "orange"}});
        type("submission.status", "评审状态", "", 9, now);
        items("submission.status", new String[][]{{"pending", "待评审", "orange"}, {"returned", "已退回", "red"}, {"passed", "评审通过", "green"}});
        type("defense.scenario", "答辩情境", "答辩时随机抽取的新情境", 10, now);
        items("defense.scenario", new String[][]{{"surge", "突发客流", "red"}, {"supply", "供应中断", "orange"}, {"exam", "考试周高峰", "red"},
                {"maintenance", "楼层检修", "orange"}, {"coldwave", "寒潮来袭", "blue"}, {"boiler", "设备故障", "orange"}});
    }

    private void type(String code, String name, String remark, int sort, long ts) {
        db.exec("INSERT INTO dict_type (code, name, remark, sort_order, updated_at) VALUES (?,?,?,?,?)", code, name, remark, sort, ts);
    }

    private void items(String type, String[][] rows) {
        long ts = System.currentTimeMillis();
        for (int i = 0; i < rows.length; i++) {
            db.exec("INSERT INTO dict_item (id, type_code, code, label, color, sort_order, enabled, updated_at) VALUES (?,?,?,?,?,?,TRUE,?)",
                    com.godw.atlas.core.Ids.newId("di"), type, rows[i][0], rows[i][1], rows[i][2], i + 1, ts + i);
        }
    }
}
