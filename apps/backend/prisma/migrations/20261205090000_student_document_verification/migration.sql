-- Student documents: more types (Aadhaar, TC, birth certificate) + who verified / rejected, when, and why.
-- Sirf additive.

ALTER TYPE "DocumentType" ADD VALUE IF NOT EXISTS 'aadhaar';
ALTER TYPE "DocumentType" ADD VALUE IF NOT EXISTS 'transfer_certificate';
ALTER TYPE "DocumentType" ADD VALUE IF NOT EXISTS 'birth_certificate';

ALTER TABLE "student_documents"
  ADD COLUMN "verify_note" VARCHAR(300),
  ADD COLUMN "verified_by_id" UUID,
  ADD COLUMN "verified_at" TIMESTAMPTZ(6);

ALTER TABLE "student_documents"
  ADD CONSTRAINT "student_documents_verified_by_id_fkey"
  FOREIGN KEY ("verified_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
