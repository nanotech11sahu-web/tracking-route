-- Self sign-up with a free trial, plans, and one platform super admin who sits above all companies.

-- Companies that already exist keep working with no end date (COMPLIMENTARY) and keep plain employee codes (login_code NULL).
ALTER TABLE companies
  ADD COLUMN login_code VARCHAR(8) NULL,
  ADD COLUMN access ENUM('COMPLIMENTARY','TRIAL','PAID') NOT NULL DEFAULT 'COMPLIMENTARY',
  ADD COLUMN access_ends_at DATETIME(3) NULL,
  ADD COLUMN seats INT UNSIGNED NULL,
  ADD COLUMN contact_phone VARCHAR(15) NULL,
  ADD UNIQUE KEY uq_company_login_code (login_code),
  -- One free trial per mobile number, even when two sign-ups arrive together.
  ADD UNIQUE KEY uq_company_phone (contact_phone);

CREATE TABLE plans (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(60) NOT NULL,
  price_inr INT UNSIGNED NOT NULL,
  min_users INT UNSIGNED NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A company pays the price of the tier its team size falls in: 1-3, 4-10, then 11 or more.
INSERT INTO plans (name, price_inr, min_users) VALUES ('Starter', 199, 1), ('Small Team', 149, 4), ('Large Team', 99, 11);

-- The unique "singleton" column allows one row only.
CREATE TABLE platform_admins (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  singleton TINYINT NOT NULL DEFAULT 1,
  email VARCHAR(190) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  failed_login_count INT NOT NULL DEFAULT 0,
  locked_until DATETIME(3) NULL,
  last_login_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_platform_singleton (singleton)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE platform_sessions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  admin_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_platform_token (token_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Messages from the public enquiry form. Only the platform super admin reads them.
CREATE TABLE enquiries (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  phone VARCHAR(15) NOT NULL,
  email VARCHAR(190) NULL,
  company_name VARCHAR(120) NULL,
  message VARCHAR(1000) NULL,
  consent_text VARCHAR(500) NOT NULL,
  ip VARCHAR(45) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
