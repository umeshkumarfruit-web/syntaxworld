-- Ek id, ek mobile: naye mobile login par purana mobile session band, reason ke saath
ALTER TABLE "auth_sessions" ADD COLUMN "revoked_reason" VARCHAR(40);
