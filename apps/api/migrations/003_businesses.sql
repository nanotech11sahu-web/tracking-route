-- Businesses (shops) that field staff visit, and the new visit fields.
-- Additive only: no existing row is changed or removed.

CREATE TABLE IF NOT EXISTS businesses (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(120) NOT NULL,
  contact_name VARCHAR(120) NULL,
  mobile VARCHAR(10) NULL,
  address VARCHAR(255) NULL,
  city VARCHAR(80) NULL,
  pincode VARCHAR(6) NULL,
  category VARCHAR(60) NULL,
  lat DECIMAL(10,7) NULL,
  lng DECIMAL(10,7) NULL,
  source VARCHAR(10) NOT NULL DEFAULT 'DASHBOARD',
  import_batch VARCHAR(36) NULL,
  created_by_employee_id BIGINT UNSIGNED NULL,
  created_by_user_id BIGINT UNSIGNED NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_business_mobile (company_id, mobile),
  KEY idx_business_name (company_id, name),
  KEY idx_business_city (company_id, city)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE visits MODIFY client_id BIGINT UNSIGNED NULL;
ALTER TABLE visits ADD COLUMN business_id BIGINT UNSIGNED NULL AFTER client_id;
ALTER TABLE visits ADD COLUMN purpose VARCHAR(30) NULL;
ALTER TABLE visits ADD COLUMN result VARCHAR(30) NULL;
ALTER TABLE visits ADD COLUMN follow_up_date DATE NULL;
ALTER TABLE visits ADD COLUMN check_in_address VARCHAR(255) NULL;
ALTER TABLE visits ADD COLUMN check_out_address VARCHAR(255) NULL;
ALTER TABLE visits ADD KEY idx_visits_business (company_id, business_id, check_in_at);
ALTER TABLE visits ADD KEY idx_visits_follow_up (company_id, follow_up_date);
ALTER TABLE visits ADD KEY idx_visits_open (company_id, employee_id, check_out_at);
