CREATE TABLE IF NOT EXISTS rubric (
  id VARCHAR(32) PRIMARY KEY,
  name VARCHAR(64) NOT NULL,
  description VARCHAR(512),
  dimensions CLOB NOT NULL,
  status VARCHAR(16) NOT NULL,
  created_by VARCHAR(32),
  created_by_name VARCHAR(64),
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_policy (
  challenge_id VARCHAR(32) PRIMARY KEY,
  challenge_title VARCHAR(128),
  allow_researcher BOOLEAN NOT NULL,
  allow_questioner BOOLEAN NOT NULL,
  allow_strategist BOOLEAN NOT NULL,
  max_delegations INT NOT NULL,
  require_evidence_on_verdict BOOLEAN NOT NULL,
  notes VARCHAR(512),
  updated_by VARCHAR(32),
  updated_by_name VARCHAR(64),
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS diagnostic (
  id VARCHAR(32) PRIMARY KEY,
  project_id VARCHAR(32) NOT NULL,
  challenge_id VARCHAR(32),
  challenge_title VARCHAR(128),
  theme VARCHAR(32),
  student_id VARCHAR(32) NOT NULL,
  student_name VARCHAR(64),
  questions CLOB NOT NULL,
  answers CLOB,
  scores CLOB,
  summary VARCHAR(1024),
  plan_items CLOB,
  status VARCHAR(16) NOT NULL,
  created_at BIGINT NOT NULL,
  completed_at BIGINT
);
CREATE INDEX IF NOT EXISTS idx_diag_student ON diagnostic(student_id);

CREATE TABLE IF NOT EXISTS submission (
  id VARCHAR(32) PRIMARY KEY,
  project_id VARCHAR(32) NOT NULL,
  student_id VARCHAR(32),
  student_name VARCHAR(64),
  plan_id VARCHAR(32),
  version_no INT,
  plan_title VARCHAR(128),
  challenge_title VARCHAR(128),
  theme VARCHAR(32),
  evidence_run_ids CLOB,
  evidence CLOB,
  note VARCHAR(1024),
  status VARCHAR(16) NOT NULL,
  review_note VARCHAR(1024),
  reviewed_by VARCHAR(32),
  reviewed_by_name VARCHAR(64),
  round INT NOT NULL,
  submitted_at BIGINT NOT NULL,
  reviewed_at BIGINT
);
CREATE INDEX IF NOT EXISTS idx_sub_project ON submission(project_id);

CREATE TABLE IF NOT EXISTS defense (
  id VARCHAR(32) PRIMARY KEY,
  project_id VARCHAR(32) NOT NULL,
  student_id VARCHAR(32),
  student_name VARCHAR(64),
  challenge_id VARCHAR(32),
  challenge_title VARCHAR(128),
  theme VARCHAR(32),
  scenario VARCHAR(32),
  scenario_title VARCHAR(128),
  brief VARCHAR(2048),
  rubric_id VARCHAR(32),
  questions CLOB NOT NULL,
  answers CLOB,
  evaluation CLOB,
  status VARCHAR(16) NOT NULL,
  ai_off BOOLEAN NOT NULL,
  started_at BIGINT NOT NULL,
  submitted_at BIGINT,
  evaluated_at BIGINT
);
CREATE INDEX IF NOT EXISTS idx_def_project ON defense(project_id);

CREATE TABLE IF NOT EXISTS credential (
  id VARCHAR(32) PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  student_id VARCHAR(32),
  student_name VARCHAR(64),
  project_id VARCHAR(32),
  defense_id VARCHAR(32),
  challenge_title VARCHAR(128),
  theme VARCHAR(32),
  rubric_id VARCHAR(32),
  rubric_name VARCHAR(64),
  scores CLOB NOT NULL,
  level VARCHAR(16),
  issued_by VARCHAR(32),
  issued_by_name VARCHAR(64),
  note VARCHAR(512),
  issued_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS student_misconception (
  student_id VARCHAR(32) NOT NULL,
  code VARCHAR(32) NOT NULL,
  hit_count INT NOT NULL,
  first_seen BIGINT NOT NULL,
  last_seen BIGINT NOT NULL,
  addressed_by VARCHAR(32),
  addressed_at BIGINT,
  last_evidence VARCHAR(512),
  PRIMARY KEY (student_id, code)
);

CREATE TABLE IF NOT EXISTS decision_sync (
  id VARCHAR(32) PRIMARY KEY,
  processed_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS intervention (
  id VARCHAR(32) PRIMARY KEY,
  class_name VARCHAR(64),
  code VARCHAR(32) NOT NULL,
  title VARCHAR(128) NOT NULL,
  task_text VARCHAR(1024),
  question VARCHAR(1024) NOT NULL,
  options CLOB NOT NULL,
  correct_index INT NOT NULL,
  baseline CLOB,
  student_ids CLOB,
  status VARCHAR(16) NOT NULL,
  created_by VARCHAR(32),
  created_by_name VARCHAR(64),
  created_at BIGINT NOT NULL,
  closed_at BIGINT
);

CREATE TABLE IF NOT EXISTS micro_task (
  id VARCHAR(32) PRIMARY KEY,
  intervention_id VARCHAR(32) NOT NULL,
  student_id VARCHAR(32) NOT NULL,
  student_name VARCHAR(64),
  learn_task_id VARCHAR(32),
  status VARCHAR(16) NOT NULL,
  attempt CLOB,
  completed_at BIGINT
);
CREATE INDEX IF NOT EXISTS idx_micro_student ON micro_task(student_id);

CREATE TABLE IF NOT EXISTS profile_snapshot (
  id VARCHAR(32) PRIMARY KEY,
  student_id VARCHAR(32) NOT NULL,
  source VARCHAR(32) NOT NULL,
  scores CLOB NOT NULL,
  created_at BIGINT NOT NULL
);

-- 每次提交立即落盘，异常终止也不丢数据
SET WRITE_DELAY 0;
