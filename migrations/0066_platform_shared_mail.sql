-- Multi-company phase 4: may a company that has not set up its own email send through the main company's sender?
-- NULL or 1 = yes (default), 0 = no. Lives in the primary company's database like the rest of platform_companies.
ALTER TABLE platform_companies ADD COLUMN shared_mail INTEGER;
