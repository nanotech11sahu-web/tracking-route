CREATE TABLE companies (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  timezone VARCHAR(40) NOT NULL DEFAULT 'Asia/Kolkata',
  settings JSON NULL,
  status ENUM('ACTIVE','SUSPENDED') NOT NULL DEFAULT 'ACTIVE',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at DATETIME(3) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(80) NOT NULL,
  email VARCHAR(190) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('SUPER_ADMIN','ADMIN','MANAGER') NOT NULL,
  status ENUM('ACTIVE','DISABLED') NOT NULL DEFAULT 'ACTIVE',
  failed_login_count INT NOT NULL DEFAULT 0,
  locked_until DATETIME(3) NULL,
  last_login_at DATETIME(3) NULL,
  mfa_secret VARCHAR(64) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at DATETIME(3) NULL,
  UNIQUE KEY uq_users_email (company_id, email),
  KEY idx_users_company_role (company_id, role),
  CONSTRAINT fk_users_company FOREIGN KEY (company_id) REFERENCES companies(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employees (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  employee_code VARCHAR(20) NOT NULL,
  name VARCHAR(80) NOT NULL,
  phone VARCHAR(10) NOT NULL,
  email VARCHAR(190) NULL,
  password_hash VARCHAR(255) NOT NULL,
  manager_id BIGINT UNSIGNED NULL,
  team VARCHAR(60) NULL,
  photo_id VARCHAR(255) NULL,
  shift_start CHAR(5) NULL,
  shift_end CHAR(5) NULL,
  work_days VARCHAR(20) NOT NULL DEFAULT '1,2,3,4,5,6',
  status ENUM('ACTIVE','SUSPENDED','EXITED') NOT NULL DEFAULT 'ACTIVE',
  failed_login_count INT NOT NULL DEFAULT 0,
  locked_until DATETIME(3) NULL,
  last_login_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at DATETIME(3) NULL,
  UNIQUE KEY uq_emp_code (company_id, employee_code),
  UNIQUE KEY uq_emp_phone (company_id, phone),
  KEY idx_emp_company_manager (company_id, manager_id),
  KEY idx_emp_company_team (company_id, team),
  KEY idx_emp_company_status (company_id, status),
  CONSTRAINT fk_emp_company FOREIGN KEY (company_id) REFERENCES companies(id),
  CONSTRAINT fk_emp_manager FOREIGN KEY (manager_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE devices (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  device_id VARCHAR(100) NOT NULL,
  install_id VARCHAR(100) NULL,
  manufacturer VARCHAR(60) NULL,
  model VARCHAR(80) NULL,
  os_version VARCHAR(30) NULL,
  app_version VARCHAR(30) NULL,
  fcm_token VARCHAR(512) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  active_employee_id BIGINT UNSIGNED GENERATED ALWAYS AS (IF(is_active = 1, employee_id, NULL)) STORED,
  bound_at DATETIME(3) NOT NULL,
  unbound_at DATETIME(3) NULL,
  last_seen_at DATETIME(3) NULL,
  last_state JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_device_active_employee (company_id, active_employee_id),
  KEY idx_device_company_employee (company_id, employee_id),
  KEY idx_device_last_seen (company_id, last_seen_at),
  CONSTRAINT fk_device_employee FOREIGN KEY (employee_id) REFERENCES employees(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE refresh_tokens (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  subject_type ENUM('USER','EMPLOYEE') NOT NULL,
  subject_id BIGINT UNSIGNED NOT NULL,
  device_id VARCHAR(100) NULL,
  family_id CHAR(32) NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3) NULL,
  replaced_by BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_refresh_hash (token_hash),
  KEY idx_refresh_family (family_id),
  KEY idx_refresh_subject (company_id, subject_type, subject_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE consents (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  version VARCHAR(20) NOT NULL,
  accepted_at DATETIME(3) NOT NULL,
  ip VARCHAR(45) NULL,
  device_id VARCHAR(100) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_consent (company_id, employee_id, version),
  CONSTRAINT fk_consent_employee FOREIGN KEY (employee_id) REFERENCES employees(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE work_sessions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  device_id VARCHAR(100) NULL,
  client_session_id VARCHAR(64) NOT NULL,
  status ENUM('OPEN','CLOSED','AUTO_CLOSED','FORCE_CLOSED') NOT NULL DEFAULT 'OPEN',
  open_employee_id BIGINT UNSIGNED GENERATED ALWAYS AS (IF(status = 'OPEN', employee_id, NULL)) STORED,
  punch_in_at DATETIME(3) NOT NULL,
  punch_in_received_at DATETIME(3) NOT NULL,
  punch_in_lat DECIMAL(10,7) NOT NULL,
  punch_in_lng DECIMAL(10,7) NOT NULL,
  punch_in_accuracy_m FLOAT NULL,
  punch_in_selfie_id VARCHAR(255) NULL,
  punch_in_flags JSON NULL,
  offline_punch_in TINYINT(1) NOT NULL DEFAULT 0,
  punch_out_at DATETIME(3) NULL,
  punch_out_lat DECIMAL(10,7) NULL,
  punch_out_lng DECIMAL(10,7) NULL,
  punch_out_accuracy_m FLOAT NULL,
  punch_out_selfie_id VARCHAR(255) NULL,
  punch_out_reason VARCHAR(20) NULL,
  total_distance_m INT NOT NULL DEFAULT 0,
  estimated_distance_m INT NOT NULL DEFAULT 0,
  moving_time_s INT NOT NULL DEFAULT 0,
  stopped_time_s INT NOT NULL DEFAULT 0,
  point_count INT NOT NULL DEFAULT 0,
  gap_count INT NOT NULL DEFAULT 0,
  jump_count INT NOT NULL DEFAULT 0,
  flags JSON NULL,
  last_point_at DATETIME(3) NULL,
  needs_recompute TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_client_session (company_id, client_session_id),
  UNIQUE KEY uq_one_open_session (company_id, open_employee_id),
  KEY idx_ws_employee_time (company_id, employee_id, punch_in_at),
  KEY idx_ws_status (company_id, status),
  CONSTRAINT fk_ws_employee FOREIGN KEY (employee_id) REFERENCES employees(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE location_points (
  id BIGINT UNSIGNED AUTO_INCREMENT,
  company_id BIGINT UNSIGNED NOT NULL,
  session_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  client_point_id VARCHAR(64) NOT NULL,
  recorded_at DATETIME(3) NOT NULL,
  received_at DATETIME(3) NOT NULL,
  lat DECIMAL(10,7) NOT NULL,
  lng DECIMAL(10,7) NOT NULL,
  accuracy_m FLOAT NULL,
  speed_mps FLOAT NULL,
  bearing FLOAT NULL,
  altitude_m FLOAT NULL,
  provider VARCHAR(12) NULL,
  is_mock TINYINT(1) NOT NULL DEFAULT 0,
  battery_pct TINYINT UNSIGNED NULL,
  is_charging TINYINT(1) NULL,
  network_type VARCHAR(12) NULL,
  elapsed_realtime_ns BIGINT UNSIGNED NULL,
  flags SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  used_for_distance TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id, recorded_at),
  UNIQUE KEY uq_point (company_id, client_point_id, recorded_at),
  KEY idx_lp_session_time (session_id, recorded_at),
  KEY idx_lp_employee_time (company_id, employee_id, recorded_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
PARTITION BY RANGE (TO_DAYS(recorded_at)) ({{PARTITIONS}});

CREATE TABLE device_events (
  id BIGINT UNSIGNED AUTO_INCREMENT,
  company_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  session_id BIGINT UNSIGNED NULL,
  client_event_id VARCHAR(64) NOT NULL,
  type VARCHAR(30) NOT NULL,
  payload JSON NULL,
  occurred_at DATETIME(3) NOT NULL,
  received_at DATETIME(3) NOT NULL,
  elapsed_realtime_ns BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id, occurred_at),
  UNIQUE KEY uq_event (company_id, client_event_id, occurred_at),
  KEY idx_de_session_time (session_id, occurred_at),
  KEY idx_de_employee_time (company_id, employee_id, occurred_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
PARTITION BY RANGE (TO_DAYS(occurred_at)) ({{PARTITIONS}});

CREATE TABLE route_segments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  session_id BIGINT UNSIGNED NOT NULL,
  seq INT NOT NULL,
  kind ENUM('TRACK','GAP') NOT NULL DEFAULT 'TRACK',
  from_point_id BIGINT UNSIGNED NULL,
  to_point_id BIGINT UNSIGNED NULL,
  started_at DATETIME(3) NULL,
  ended_at DATETIME(3) NULL,
  distance_m INT NOT NULL DEFAULT 0,
  duration_s INT NOT NULL DEFAULT 0,
  polyline MEDIUMTEXT NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_route_seq (session_id, seq),
  KEY idx_route_company (company_id, session_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE clients (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(120) NOT NULL,
  phone VARCHAR(10) NULL,
  type VARCHAR(40) NULL,
  address VARCHAR(255) NULL,
  lat DECIMAL(10,7) NOT NULL,
  lng DECIMAL(10,7) NOT NULL,
  radius_m INT NOT NULL DEFAULT 100,
  created_by_employee_id BIGINT UNSIGNED NULL,
  verified TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at DATETIME(3) NULL,
  KEY idx_clients_lat_lng (company_id, lat, lng),
  KEY idx_clients_name (company_id, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE stops (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  session_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  center_lat DECIMAL(10,7) NOT NULL,
  center_lng DECIMAL(10,7) NOT NULL,
  arrived_at DATETIME(3) NOT NULL,
  departed_at DATETIME(3) NULL,
  duration_s INT NOT NULL DEFAULT 0,
  address VARCHAR(255) NULL,
  matched_client_id BIGINT UNSIGNED NULL,
  matched_visit_id BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_stops_session (company_id, session_id, arrived_at),
  KEY idx_stops_employee (company_id, employee_id, arrived_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE visits (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  session_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  client_id BIGINT UNSIGNED NOT NULL,
  client_visit_id VARCHAR(64) NOT NULL,
  check_in_at DATETIME(3) NOT NULL,
  check_in_lat DECIMAL(10,7) NOT NULL,
  check_in_lng DECIMAL(10,7) NOT NULL,
  check_in_distance_from_client_m INT NULL,
  check_out_at DATETIME(3) NULL,
  check_out_lat DECIMAL(10,7) NULL,
  check_out_lng DECIMAL(10,7) NULL,
  outcome VARCHAR(20) NULL,
  note VARCHAR(500) NULL,
  photo_ids JSON NULL,
  flags JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_client_visit (company_id, client_visit_id),
  KEY idx_visits_session (company_id, session_id),
  KEY idx_visits_employee (company_id, employee_id, check_in_at),
  KEY idx_visits_client (company_id, client_id, check_in_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE live_state (
  company_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  data LONGTEXT NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (company_id, employee_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE idempotency_keys (
  company_id BIGINT UNSIGNED NOT NULL,
  idem_key VARCHAR(190) NOT NULL,
  response LONGTEXT NULL,
  expires_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (company_id, idem_key),
  KEY idx_idem_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE geocode_cache (
  geohash VARCHAR(12) PRIMARY KEY,
  address VARCHAR(255) NOT NULL,
  provider VARCHAR(20) NOT NULL,
  fetched_at DATETIME(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE alerts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  session_id BIGINT UNSIGNED NULL,
  type VARCHAR(30) NOT NULL,
  severity ENUM('INFO','WARNING','CRITICAL') NOT NULL,
  message VARCHAR(255) NOT NULL,
  data JSON NULL,
  status ENUM('OPEN','ACKNOWLEDGED','RESOLVED') NOT NULL DEFAULT 'OPEN',
  acknowledged_by BIGINT UNSIGNED NULL,
  acknowledged_at DATETIME(3) NULL,
  resolved_at DATETIME(3) NULL,
  resolution_note VARCHAR(500) NULL,
  dedupe_key VARCHAR(120) NOT NULL,
  open_dedupe_key VARCHAR(120) GENERATED ALWAYS AS (IF(status <> 'RESOLVED', dedupe_key, NULL)) STORED,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_open_alert (company_id, open_dedupe_key),
  KEY idx_alerts_status (company_id, status, created_at),
  KEY idx_alerts_employee (company_id, employee_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE geofences (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(120) NOT NULL,
  type ENUM('OFFICE','ZONE','RESTRICTED') NOT NULL,
  shape_type ENUM('POLYGON','CIRCLE') NOT NULL,
  geometry JSON NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at DATETIME(3) NULL,
  KEY idx_geofences_company (company_id, active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE settings (
  company_id BIGINT UNSIGNED NOT NULL,
  `key` VARCHAR(60) NOT NULL,
  value JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (company_id, `key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE app_versions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  version_code INT NOT NULL,
  version_name VARCHAR(30) NOT NULL,
  download_url VARCHAR(500) NOT NULL,
  sha256 CHAR(64) NOT NULL,
  size_bytes BIGINT UNSIGNED NULL,
  min_supported_code INT NOT NULL,
  force_update TINYINT(1) NOT NULL DEFAULT 0,
  release_notes VARCHAR(2000) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_app_version (company_id, version_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE audit_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NULL,
  actor_type ENUM('USER','EMPLOYEE','SYSTEM','ANONYMOUS') NOT NULL,
  actor_id BIGINT UNSIGNED NULL,
  action VARCHAR(60) NOT NULL,
  entity VARCHAR(40) NULL,
  entity_id VARCHAR(40) NULL,
  `before` JSON NULL,
  `after` JSON NULL,
  ip VARCHAR(45) NULL,
  user_agent VARCHAR(255) NULL,
  at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_audit_company_time (company_id, at),
  KEY idx_audit_entity (company_id, entity, entity_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE jobs_lock (
  name VARCHAR(60) PRIMARY KEY,
  locked_until DATETIME(3) NOT NULL,
  last_run_at DATETIME(3) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
