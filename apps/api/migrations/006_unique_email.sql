-- One email signs in to exactly one company (the old key was per company).
-- On its own because it is the one step existing data can refuse: if it fails, nothing else has been changed yet.
ALTER TABLE users DROP KEY uq_users_email, ADD UNIQUE KEY uq_users_email (email);
