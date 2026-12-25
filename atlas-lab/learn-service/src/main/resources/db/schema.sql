CREATE TABLE IF NOT EXISTS challenge (
  id VARCHAR(32) PRIMARY KEY,
  theme VARCHAR(32) NOT NULL,
  title VARCHAR(128) NOT NULL,
  brief VARCHAR(1024) NOT NULL,
  background VARCHAR(2048),
  goal VARCHAR(512),
  difficulty VARCHAR(16) NOT NULL,
  status VARCHAR(16) NOT NULL,
  rubric_id VARCHAR(32),
  creator_id VARCHAR(32),
  creator_name VARCHAR(64),
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  published_at BIGINT
);

CREATE TABLE IF NOT EXISTS project (
  id VARCHAR(32) PRIMARY KEY,
  challenge_id VARCHAR(32) NOT NULL,
  student_id VARCHAR(32) NOT NULL,
  student_name VARCHAR(64),
  status VARCHAR(16) NOT NULL,
  current_plan_id VARCHAR(32),
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_project_student ON project(student_id);

CREATE TABLE IF NOT EXISTS hypothesis (
  id VARCHAR(32) PRIMARY KEY,
  project_id VARCHAR(32) NOT NULL,
  text VARCHAR(1024) NOT NULL,
  metric VARCHAR(512),
  status VARCHAR(16) NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_hyp_project ON hypothesis(project_id);

CREATE TABLE IF NOT EXISTS plan (
  id VARCHAR(32) PRIMARY KEY,
  project_id VARCHAR(32) NOT NULL,
  version_no INT NOT NULL,
  title VARCHAR(128),
  summary VARCHAR(1024),
  params CLOB NOT NULL,
  hypothesis_ids CLOB,
  basis VARCHAR(1024),
  status VARCHAR(16) NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_plan_project ON plan(project_id);

CREATE TABLE IF NOT EXISTS sandbox_run (
  id VARCHAR(32) PRIMARY KEY,
  project_id VARCHAR(32) NOT NULL,
  plan_id VARCHAR(32),
  scenario VARCHAR(32) NOT NULL,
  params CLOB NOT NULL,
  result CLOB NOT NULL,
  label VARCHAR(128),
  agent_task_id VARCHAR(32),
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_run_project ON sandbox_run(project_id);

CREATE TABLE IF NOT EXISTS agent_task (
  id VARCHAR(32) PRIMARY KEY,
  project_id VARCHAR(32) NOT NULL,
  student_id VARCHAR(32),
  agent VARCHAR(16) NOT NULL,
  task_type VARCHAR(32) NOT NULL,
  input CLOB,
  output CLOB,
  status VARCHAR(16) NOT NULL,
  model VARCHAR(64),
  created_at BIGINT NOT NULL,
  decided_at BIGINT
);
CREATE INDEX IF NOT EXISTS idx_agent_project ON agent_task(project_id);

CREATE TABLE IF NOT EXISTS decision (
  id VARCHAR(32) PRIMARY KEY,
  project_id VARCHAR(32) NOT NULL,
  student_id VARCHAR(32) NOT NULL,
  kind VARCHAR(32) NOT NULL,
  title VARCHAR(256) NOT NULL,
  detail VARCHAR(2048),
  reasoning VARCHAR(2048),
  evidence CLOB,
  meta CLOB,
  ai_involved BOOLEAN NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_decision_project ON decision(project_id);
CREATE INDEX IF NOT EXISTS idx_decision_student ON decision(student_id);

CREATE TABLE IF NOT EXISTS task (
  id VARCHAR(32) PRIMARY KEY,
  project_id VARCHAR(32),
  student_id VARCHAR(32) NOT NULL,
  kind VARCHAR(32) NOT NULL,
  title VARCHAR(256) NOT NULL,
  detail VARCHAR(1024),
  status VARCHAR(16) NOT NULL,
  source VARCHAR(16) NOT NULL,
  link CLOB,
  created_at BIGINT NOT NULL,
  done_at BIGINT
);
CREATE INDEX IF NOT EXISTS idx_task_student ON task(student_id);

-- 每次提交立即落盘，异常终止也不丢数据
SET WRITE_DELAY 0;
