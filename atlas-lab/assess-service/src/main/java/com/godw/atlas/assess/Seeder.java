package com.godw.atlas.assess;

import com.godw.atlas.core.Db;
import com.godw.atlas.core.Json;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

/** 数据库为空时写入默认评价量规。 */
@Component
public class Seeder implements ApplicationRunner {
    public static final String DEFAULT_DIMENSIONS = """
            [
              {"code":"framing","name":"问题界定","weight":20,"desc":"把现实难题转成有口径、有目标值的问题",
               "levels":[{"level":1,"label":"需要支持","desc":"依赖 AI 给出问题定义，说不清衡量口径"},{"level":2,"label":"有意识但不稳","desc":"有方向但指标模糊，缺少目标值"},
                         {"level":3,"label":"熟练运用","desc":"假设可度量，口径清楚，能说出目标值"},{"level":4,"label":"迁移自如","desc":"能独立说清新情境改变了哪个前提，并守住关键约束"}]},
              {"code":"evidence","name":"证据推理","weight":30,"desc":"用数据和实验支撑或推翻判断，而不是凭感觉",
               "levels":[{"level":1,"label":"需要支持","desc":"未经验证直接采纳或驳回 AI 的结论"},{"level":2,"label":"有意识但不稳","desc":"知道要验证，但理由不具体、缺少数值"},
                         {"level":3,"label":"熟练运用","desc":"每个裁决都附沙盘证据，理由可复核"},{"level":4,"label":"迁移自如","desc":"在新情境里自行设定警戒线并说明依据"}]},
              {"code":"tradeoff","name":"约束权衡","weight":25,"desc":"在多条约束之间找平衡并承担取舍代价",
               "levels":[{"level":1,"label":"需要支持","desc":"只盯一个指标，忽视其他约束"},{"level":2,"label":"有意识但不稳","desc":"知道有冲突但说不清代价"},
                         {"level":3,"label":"熟练运用","desc":"方案在多个情境下都不破约束，能解释取舍"},{"level":4,"label":"迁移自如","desc":"面对新约束冲突能快速找到新的平衡点"}]},
              {"code":"transfer","name":"迁移应用","weight":25,"desc":"把学到的判断方法用到没见过的情况",
               "levels":[{"level":1,"label":"需要支持","desc":"条件一变就沿用旧方案或重新依赖 AI"},{"level":2,"label":"有意识但不稳","desc":"知道要调整，但动作不具体"},
                         {"level":3,"label":"熟练运用","desc":"能按新条件推算并做出具体调整"},{"level":4,"label":"迁移自如","desc":"独立完成估算、取舍并说明理由"}]}
            ]""";

    private final Db db;

    public Seeder(Db db) {
        this.db = db;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (db.count("SELECT COUNT(*) FROM rubric") > 0) return;
        long now = System.currentTimeMillis();
        db.exec("INSERT INTO rubric (id, name, description, dimensions, status, created_by, created_by_name, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
                "rub_practice", "实践问题解决量规", "面向真实问题的实践能力，四个维度共同构成能力凭证的评分口径。",
                Json.str(Json.node(DEFAULT_DIMENSIONS)), "published", "t1", "王慧", now, now);
    }
}
