ALTER TYPE "DocumentType" ADD VALUE 'PAYMENT_SUMMARY';
CREATE TYPE "DocumentStatus" AS ENUM ('ISSUED','SUPERSEDED','LEGACY');
ALTER TABLE "Document" ADD COLUMN "paymentId" UUID,
  ADD COLUMN "requestKey" UUID UNIQUE,
  ADD COLUMN "requestHash" TEXT,
  ADD COLUMN "templateVersion" VARCHAR(20) NOT NULL DEFAULT '1.0',
  ADD COLUMN status "DocumentStatus" NOT NULL DEFAULT 'LEGACY',
  ADD COLUMN format VARCHAR(20) NOT NULL DEFAULT 'A4',
  ADD COLUMN checksum VARCHAR(64),
  ADD COLUMN "pdfBytes" BYTEA,
  ADD COLUMN "printHtml" TEXT,
  ADD COLUMN "replacesId" UUID UNIQUE,
  ADD COLUMN "replacementReason" VARCHAR(500),
  ADD CONSTRAINT "Document_payment_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"(id) ON DELETE RESTRICT,
  ADD CONSTRAINT "Document_replaces_fkey" FOREIGN KEY ("replacesId") REFERENCES "Document"(id) ON DELETE RESTRICT;
ALTER TABLE "Document" ALTER COLUMN status SET DEFAULT 'ISSUED';
ALTER TABLE "Document" ADD CONSTRAINT "Document_issued_content" CHECK (status = 'LEGACY' OR
  ("pdfBytes" IS NOT NULL AND octet_length("pdfBytes") > 100 AND checksum ~ '^[a-f0-9]{64}$' AND "printHtml" IS NOT NULL AND "requestKey" IS NOT NULL));
CREATE INDEX "Document_type_issuedAt_idx" ON "Document"(type,"issuedAt");
CREATE TABLE "DocumentCounter" (year INTEGER PRIMARY KEY, value INTEGER NOT NULL DEFAULT 0 CHECK(value >= 0));
CREATE FUNCTION protect_issued_document() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Issued documents cannot be deleted' USING ERRCODE='23514'; END IF;
  IF (to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status') OR
     NOT (OLD.status IN ('ISSUED','LEGACY') AND NEW.status = 'SUPERSEDED') THEN
    RAISE EXCEPTION 'Issued document content is immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "Document_immutable" BEFORE UPDATE OR DELETE ON "Document" FOR EACH ROW EXECUTE FUNCTION protect_issued_document();
ALTER TABLE "AuditLog" ADD COLUMN "actorRole" "Role";
CREATE FUNCTION capture_audit_role() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN
  IF NEW."actorId" IS NOT NULL THEN SELECT role INTO NEW."actorRole" FROM "User" WHERE id=NEW."actorId"; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "AuditLog_actor_role" BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION capture_audit_role();
CREATE INDEX "AuditLog_action_createdAt" ON "AuditLog"(action,"createdAt");
CREATE INDEX "AuditLog_role_createdAt" ON "AuditLog"("actorRole","createdAt");
