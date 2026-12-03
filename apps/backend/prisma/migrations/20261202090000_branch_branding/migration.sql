-- Branch branding: apna naam (jaise "Rohit Classes") + logo. Sirf additive.

ALTER TABLE "branches" ADD COLUMN "brand_name" VARCHAR(120),
ADD COLUMN "logo_file_id" UUID;

ALTER TABLE "branches" ADD CONSTRAINT "branches_logo_file_id_fkey" FOREIGN KEY ("logo_file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
