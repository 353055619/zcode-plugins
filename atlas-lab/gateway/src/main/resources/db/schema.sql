CREATE TABLE IF NOT EXISTS access_log (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  request_id VARCHAR(64) NOT NULL,
  log_day VARCHAR(10) NOT NULL,
  method VARCHAR(8) NOT NULL,
  path VARCHAR(512) NOT NULL,
  path_tpl VARCHAR(256) NOT NULL,
  route_id VARCHAR(32),
  service VARCHAR(32),
  user_id VARCHAR(32),
  user_role VARCHAR(16),
  status INT NOT NULL,
  duration_ms INT NOT NULL,
  error VARCHAR(255),
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_access_day ON access_log(log_day);
CREATE INDEX IF NOT EXISTS idx_access_rid ON access_log(request_id);
CREATE INDEX IF NOT EXISTS idx_access_tpl ON access_log(path_tpl);

-- 每次提交立即落盘，异常终止也不丢数据
SET WRITE_DELAY 0;
