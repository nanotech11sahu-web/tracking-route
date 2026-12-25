-- The company's contact address changed; the platform admin signs in with the new one. The password stays the same.
UPDATE platform_admins SET email = 'pmcsmarttrack@gmail.com' WHERE email = 'pmcyellowpages@gmail.com';
