CREATE TABLE daily_summaries (
  company_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  day DATE NOT NULL,
  first_punch_in DATETIME(3) NULL,
  last_punch_out DATETIME(3) NULL,
  session_count INT NOT NULL DEFAULT 0,
  on_duty_s INT NOT NULL DEFAULT 0,
  distance_m INT NOT NULL DEFAULT 0,
  estimated_distance_m INT NOT NULL DEFAULT 0,
  moving_time_s INT NOT NULL DEFAULT 0,
  stopped_time_s INT NOT NULL DEFAULT 0,
  visit_count INT NOT NULL DEFAULT 0,
  stop_count INT NOT NULL DEFAULT 0,
  alert_count INT NOT NULL DEFAULT 0,
  gap_count INT NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'ABSENT',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (company_id, employee_id, day),
  KEY idx_daily_day (company_id, day)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE report_exports (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  report VARCHAR(20) NOT NULL,
  format VARCHAR(5) NOT NULL,
  params JSON NULL,
  status ENUM('PENDING','READY','FAILED') NOT NULL DEFAULT 'PENDING',
  file_name VARCHAR(120) NULL,
  content LONGBLOB NULL,
  row_count INT NULL,
  error VARCHAR(255) NULL,
  expires_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_exports_user (company_id, user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE maps_usage (
  company_id BIGINT UNSIGNED NOT NULL,
  month CHAR(7) NOT NULL,
  api VARCHAR(20) NOT NULL,
  calls INT NOT NULL DEFAULT 0,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (company_id, month, api)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE users ADD COLUMN notify_prefs JSON NULL AFTER mfa_secret;

ALTER TABLE stops ADD COLUMN point_count INT NOT NULL DEFAULT 0 AFTER duration_s;

ALTER TABLE visits ADD COLUMN check_in_accuracy_m FLOAT NULL AFTER check_in_lng;
