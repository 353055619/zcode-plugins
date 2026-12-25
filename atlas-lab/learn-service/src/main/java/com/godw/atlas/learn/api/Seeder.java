package com.godw.atlas.learn.api;

import com.godw.atlas.core.Db;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

/** 数据库为空时写入三个预置挑战（对应三个沙盘主题，均为合成数据）。 */
@Component
public class Seeder implements ApplicationRunner {
    private final Db db;

    public Seeder(Db db) {
        this.db = db;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (db.count("SELECT COUNT(*) FROM challenge") > 0) return;
        long now = System.currentTimeMillis();
        challenge("ch_canteen", "canteen", "食堂浪费减三成，排队不变长", "basic", "published", now);
        challenge("ch_library", "library", "期末月：等位更短，空座更少", "basic", "published", now + 1);
        challenge("ch_hotwater", "hotwater", "热水少耗两成半，晚高峰不断供", "advanced", "draft", now + 2);
    }

    private void challenge(String id, String theme, String title, String level, String status, long ts) {
        var th = com.godw.atlas.learn.theme.Themes.get(theme);
        db.exec("INSERT INTO challenge (id, theme, title, brief, background, goal, difficulty, status, rubric_id, creator_id, creator_name, created_at, updated_at, published_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                id, theme, title, th.brief, th.tagline, th.goal, level, status, "rub_practice", "t1", "王慧", ts, ts, "published".equals(status) ? ts : null);
    }
}
