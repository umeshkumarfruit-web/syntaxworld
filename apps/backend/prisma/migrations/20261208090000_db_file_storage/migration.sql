-- Files ka data PostgreSQL mein (STORAGE_DRIVER=db). Sirf additive.
ALTER TYPE "StorageDriver" ADD VALUE 'db';

CREATE TABLE "file_blobs" (
    "key" VARCHAR(400) NOT NULL,
    "data" BYTEA NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "file_blobs_pkey" PRIMARY KEY ("key")
);
