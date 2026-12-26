-- Three learning channels: library extras, employee course requests, HR scheduled training, durable small files. Additive only.
ALTER TABLE departments ADD COLUMN head_user_id INT UNSIGNED NULL,
  ADD CONSTRAINT fk_dept_head FOREIGN KEY (head_user_id) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE courses ADD COLUMN objectives TEXT NULL;
ALTER TABLE lessons ADD COLUMN video_url VARCHAR(500) NULL, ADD COLUMN body MEDIUMTEXT NULL;
ALTER TABLE lesson_progress ADD COLUMN opened_at DATETIME NULL;

-- copies of documents, images and certificates: publishing replaces the server's disk, the database stays
CREATE TABLE stored_files (
  path VARCHAR(190) PRIMARY KEY,
  size_bytes INT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE stored_file_chunks (
  path VARCHAR(190) NOT NULL,
  seq INT UNSIGNED NOT NULL,
  data MEDIUMBLOB NOT NULL,
  PRIMARY KEY (path, seq),
  CONSTRAINT fk_sfc_file FOREIGN KEY (path) REFERENCES stored_files(path) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE course_requests (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  department_id INT UNSIGNED NULL,
  title VARCHAR(255) NOT NULL,
  category_id INT UNSIGNED NULL,
  provider VARCHAR(190) NOT NULL,
  description TEXT NULL,
  objectives TEXT NULL,
  training_type VARCHAR(30) NOT NULL,
  mode VARCHAR(20) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  duration_hours DECIMAL(7,2) NOT NULL,
  fee DECIMAL(12,2) NOT NULL DEFAULT 0,
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  approved_budget DECIMAL(12,2) NULL,
  reason TEXT NOT NULL,
  benefit TEXT NULL,
  website VARCHAR(500) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'draft',
  completion_date DATE NULL,
  actual_hours DECIMAL(7,2) NULL,
  submitted_at DATETIME NULL,
  completed_at DATETIME NULL,
  created_by INT UNSIGNED NULL,
  updated_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_cr_user (user_id, status),
  KEY idx_cr_status (status, department_id),
  CONSTRAINT fk_cr_org FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_cr_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_cr_dept FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL,
  CONSTRAINT fk_cr_cat FOREIGN KEY (category_id) REFERENCES course_categories(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE course_request_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  request_id INT UNSIGNED NOT NULL,
  actor_id INT UNSIGNED NULL,
  actor_name VARCHAR(150) NOT NULL,
  action VARCHAR(30) NOT NULL,
  from_status VARCHAR(20) NULL,
  to_status VARCHAR(20) NOT NULL,
  remarks VARCHAR(1000) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_cre_req (request_id, id),
  CONSTRAINT fk_cre_req FOREIGN KEY (request_id) REFERENCES course_requests(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE course_request_files (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  request_id INT UNSIGNED NOT NULL,
  kind ENUM('supporting','certificate','completion') NOT NULL,
  submission_no INT UNSIGNED NOT NULL DEFAULT 0,
  name VARCHAR(255) NOT NULL,
  path VARCHAR(190) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  size_bytes INT UNSIGNED NOT NULL,
  uploaded_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_crf_req (request_id),
  CONSTRAINT fk_crf_req FOREIGN KEY (request_id) REFERENCES course_requests(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE trainings (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id INT UNSIGNED NOT NULL,
  code VARCHAR(40) NOT NULL,
  title VARCHAR(255) NOT NULL,
  category_id INT UNSIGNED NULL,
  description TEXT NULL,
  objectives TEXT NULL,
  instructions TEXT NULL,
  trainer_name VARCHAR(255) NOT NULL,
  trainer_org VARCHAR(190) NULL,
  training_type ENUM('internal','external') NOT NULL DEFAULT 'internal',
  mode VARCHAR(20) NOT NULL,
  venue VARCHAR(190) NULL,
  capacity INT UNSIGNED NULL,
  min_attendance_pct TINYINT UNSIGNED NOT NULL DEFAULT 75,
  require_assessment TINYINT(1) NOT NULL DEFAULT 0,
  is_mandatory TINYINT(1) NOT NULL DEFAULT 0,
  issue_certificate TINYINT(1) NOT NULL DEFAULT 1,
  cost DECIMAL(12,2) NULL,
  cancelled_at DATETIME NULL,
  cancel_reason VARCHAR(500) NULL,
  created_by INT UNSIGNED NULL,
  updated_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_tr_code (organization_id, code),
  CONSTRAINT fk_tr_org FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_tr_cat FOREIGN KEY (category_id) REFERENCES course_categories(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE training_sessions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  training_id INT UNSIGNED NOT NULL,
  session_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  venue VARCHAR(190) NULL,
  trainer_name VARCHAR(255) NULL,
  UNIQUE KEY uq_ts (training_id, session_date, start_time),
  KEY idx_ts_date (session_date),
  CONSTRAINT fk_ts_tr FOREIGN KEY (training_id) REFERENCES trainings(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE training_participants (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  training_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  assessment_score DECIMAL(5,2) NULL,
  assessment_passed TINYINT(1) NULL,
  outcome VARCHAR(500) NULL,
  trainer_feedback VARCHAR(1000) NULL,
  employee_feedback VARCHAR(1000) NULL,
  employee_rating TINYINT UNSIGNED NULL,
  completion_status ENUM('pending','completed','incomplete') NOT NULL DEFAULT 'pending',
  completed_at DATETIME NULL,
  confirmed_by INT UNSIGNED NULL,
  certificate_no VARCHAR(32) NULL UNIQUE,
  certificate_issued_on DATE NULL,
  certificate_path VARCHAR(190) NULL,
  nominated_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_tp (training_id, user_id),
  KEY idx_tp_user (user_id),
  CONSTRAINT fk_tp_tr FOREIGN KEY (training_id) REFERENCES trainings(id),
  CONSTRAINT fk_tp_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE training_attendance (
  session_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  status ENUM('present','absent','late','excused') NOT NULL,
  remarks VARCHAR(255) NULL,
  marked_by INT UNSIGNED NULL,
  marked_at DATETIME NOT NULL,
  PRIMARY KEY (session_id, user_id),
  KEY idx_ta_user (user_id),
  CONSTRAINT fk_ta_sess FOREIGN KEY (session_id) REFERENCES training_sessions(id),
  CONSTRAINT fk_ta_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- every mark and correction, append-only
CREATE TABLE training_attendance_log (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  old_status VARCHAR(10) NULL,
  new_status VARCHAR(10) NULL,
  remarks VARCHAR(255) NULL,
  changed_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_tal (session_id, user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE training_files (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  training_id INT UNSIGNED NOT NULL,
  kind ENUM('material','photo') NOT NULL DEFAULT 'material',
  name VARCHAR(255) NOT NULL,
  path VARCHAR(190) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  size_bytes INT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_tf_tr FOREIGN KEY (training_id) REFERENCES trainings(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
