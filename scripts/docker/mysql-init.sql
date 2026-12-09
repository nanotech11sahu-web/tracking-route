-- Runs once, on the first start of the compose MySQL volume.
-- Adds the database the e2e tests use (npm run test:e2e with TEST_DB_PORT=3307).
CREATE DATABASE IF NOT EXISTS fieldtrack_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
GRANT ALL PRIVILEGES ON fieldtrack_test.* TO 'fieldtrack'@'%';
FLUSH PRIVILEGES;
