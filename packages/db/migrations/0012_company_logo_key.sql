-- #27: the logo lives in file storage (R2 in production, SeaweedFS in
-- development); the company keeps the object key and the API serves the bytes.
-- No company has a logo yet, so the column is only renamed.
ALTER TABLE "companies" RENAME COLUMN "logo_url" TO "logo_key";
