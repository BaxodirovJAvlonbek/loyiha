-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMIN', 'RECEPTIONIST', 'HOUSEKEEPER', 'CHEF');

-- CreateEnum
CREATE TYPE "RoomCategory" AS ENUM ('STANDARD_SINGLE', 'STANDARD_DOUBLE', 'LUX_DOUBLE', 'LUX_TRIPLE', 'STAFF_ONLY');

-- CreateEnum
CREATE TYPE "BedType" AS ENUM ('SINGLE', 'TWIN', 'DOUBLE', 'MIXED');

-- CreateEnum
CREATE TYPE "Occupancy" AS ENUM ('VACANT', 'OCCUPIED', 'OUT_OF_SERVICE');

-- CreateEnum
CREATE TYPE "Cleanliness" AS ENUM ('CLEAN', 'DIRTY', 'CLEANING', 'INSPECTION');

-- CreateEnum
CREATE TYPE "StayStatus" AS ENUM ('ACTIVE', 'CHECKED_OUT', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'CARD');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'COMPLETED', 'VOIDED');

-- CreateEnum
CREATE TYPE "CleaningType" AS ENUM ('FULL_CLEANING', 'LIGHT_CLEANING');

-- CreateEnum
CREATE TYPE "CleaningStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CheckoutReportStatus" AS ENUM ('PENDING', 'CONFIRMED', 'REJECTED');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED');

-- CreateEnum
CREATE TYPE "DocumentType" AS ENUM ('DEPARTURE', 'PAYMENT_RECEIPT');

-- CreateEnum
CREATE TYPE "JobType" AS ENUM ('BREAKFAST', 'HOUSEKEEPING');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "username" VARCHAR(100) NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "telegramUserId" BIGINT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeProfile" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "displayName" VARCHAR(200) NOT NULL,
    "phone" VARCHAR(30),

    CONSTRAINT "EmployeeProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthSession" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Room" (
    "id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "floor" INTEGER NOT NULL,
    "category" "RoomCategory" NOT NULL,
    "capacity" INTEGER NOT NULL,
    "bedType" "BedType",
    "sellable" BOOLEAN NOT NULL DEFAULT true,
    "occupancy" "Occupancy" NOT NULL DEFAULT 'VACANT',
    "cleanliness" "Cleanliness" NOT NULL DEFAULT 'CLEAN',
    "nightlyRate" BIGINT NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Room_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Guest" (
    "id" UUID NOT NULL,
    "firstName" VARCHAR(100) NOT NULL,
    "lastName" VARCHAR(100) NOT NULL,
    "middleName" VARCHAR(100),
    "passportSeries" VARCHAR(20) NOT NULL,
    "passportNumber" VARCHAR(30) NOT NULL,
    "nationality" VARCHAR(100) NOT NULL,
    "phone" VARCHAR(30),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Guest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Stay" (
    "id" UUID NOT NULL,
    "roomId" UUID NOT NULL,
    "plannedCheckIn" TIMESTAMPTZ(3) NOT NULL,
    "actualCheckIn" TIMESTAMPTZ(3) NOT NULL,
    "plannedCheckOut" TIMESTAMPTZ(3) NOT NULL,
    "actualCheckOut" TIMESTAMPTZ(3),
    "nightlyRate" BIGINT NOT NULL,
    "totalAmount" BIGINT NOT NULL,
    "status" "StayStatus" NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Stay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StayGuest" (
    "stayId" UUID NOT NULL,
    "guestId" UUID NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "StayGuest_pkey" PRIMARY KEY ("stayId","guestId")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" UUID NOT NULL,
    "stayId" UUID NOT NULL,
    "recordedById" UUID NOT NULL,
    "amount" BIGINT NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'COMPLETED',
    "transactionAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CleaningTask" (
    "id" UUID NOT NULL,
    "roomId" UUID NOT NULL,
    "stayId" UUID,
    "serviceDate" DATE NOT NULL,
    "type" "CleaningType" NOT NULL,
    "status" "CleaningStatus" NOT NULL DEFAULT 'PENDING',
    "assignedToId" UUID,
    "createdById" UUID,
    "startedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CleaningTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CheckoutReport" (
    "id" UUID NOT NULL,
    "stayId" UUID NOT NULL,
    "roomId" UUID NOT NULL,
    "reportedByUserId" UUID NOT NULL,
    "reportedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "CheckoutReportStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedByUserId" UUID,
    "reviewedAt" TIMESTAMPTZ(3),
    "notes" TEXT,

    CONSTRAINT "CheckoutReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TelegramLinkCode" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "usedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TelegramLinkCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "deliveryKey" TEXT NOT NULL,
    "type" VARCHAR(100) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMPTZ(3),
    "claimedAt" TIMESTAMPTZ(3),
    "sentAt" TIMESTAMPTZ(3),
    "externalMessageId" TEXT,
    "lastError" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BreakfastReportSnapshot" (
    "id" UUID NOT NULL,
    "serviceDate" DATE NOT NULL,
    "snapshotAt" TIMESTAMPTZ(3) NOT NULL,
    "guestCount" INTEGER NOT NULL,
    "roomCounts" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BreakfastReportSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Document" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "stayId" UUID NOT NULL,
    "issuedById" UUID NOT NULL,
    "type" "DocumentType" NOT NULL,
    "issuedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "snapshot" JSONB NOT NULL,
    "storageKey" TEXT,

    CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Setting" (
    "key" VARCHAR(100) NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Setting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "actorId" UUID,
    "action" VARCHAR(100) NOT NULL,
    "entityType" VARCHAR(100) NOT NULL,
    "entityId" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduledJobRun" (
    "id" UUID NOT NULL,
    "type" "JobType" NOT NULL,
    "serviceDate" DATE NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "lastError" TEXT,

    CONSTRAINT "ScheduledJobRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE UNIQUE INDEX "User_telegramUserId_key" ON "User"("telegramUserId");

-- CreateIndex
CREATE INDEX "User_role_active_idx" ON "User"("role", "active");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeProfile_userId_key" ON "EmployeeProfile"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "AuthSession_tokenHash_key" ON "AuthSession"("tokenHash");

-- CreateIndex
CREATE INDEX "AuthSession_userId_expiresAt_idx" ON "AuthSession"("userId", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Room_number_key" ON "Room"("number");

-- CreateIndex
CREATE INDEX "Room_occupancy_cleanliness_sellable_idx" ON "Room"("occupancy", "cleanliness", "sellable");

-- CreateIndex
CREATE INDEX "Guest_lastName_firstName_idx" ON "Guest"("lastName", "firstName");

-- CreateIndex
CREATE UNIQUE INDEX "Guest_passportSeries_passportNumber_key" ON "Guest"("passportSeries", "passportNumber");

-- CreateIndex
CREATE INDEX "Stay_status_plannedCheckOut_idx" ON "Stay"("status", "plannedCheckOut");

-- CreateIndex
CREATE INDEX "Stay_roomId_actualCheckIn_idx" ON "Stay"("roomId", "actualCheckIn");

-- CreateIndex
CREATE UNIQUE INDEX "Stay_id_roomId_key" ON "Stay"("id", "roomId");

-- CreateIndex
CREATE INDEX "StayGuest_guestId_idx" ON "StayGuest"("guestId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_idempotencyKey_key" ON "Payment"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Payment_stayId_transactionAt_idx" ON "Payment"("stayId", "transactionAt");

-- CreateIndex
CREATE INDEX "CleaningTask_serviceDate_type_status_idx" ON "CleaningTask"("serviceDate", "type", "status");

-- CreateIndex
CREATE INDEX "CleaningTask_assignedToId_status_idx" ON "CleaningTask"("assignedToId", "status");

-- CreateIndex
CREATE INDEX "CleaningTask_roomId_serviceDate_idx" ON "CleaningTask"("roomId", "serviceDate");

-- CreateIndex
CREATE UNIQUE INDEX "CleaningTask_stayId_type_serviceDate_key" ON "CleaningTask"("stayId", "type", "serviceDate");

-- CreateIndex
CREATE INDEX "CheckoutReport_status_reportedAt_idx" ON "CheckoutReport"("status", "reportedAt");

-- CreateIndex
CREATE INDEX "CheckoutReport_stayId_idx" ON "CheckoutReport"("stayId");

-- CreateIndex
CREATE INDEX "CheckoutReport_roomId_idx" ON "CheckoutReport"("roomId");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramLinkCode_codeHash_key" ON "TelegramLinkCode"("codeHash");

-- CreateIndex
CREATE INDEX "TelegramLinkCode_userId_expiresAt_idx" ON "TelegramLinkCode"("userId", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_deliveryKey_key" ON "Notification"("deliveryKey");

-- CreateIndex
CREATE INDEX "Notification_status_nextAttemptAt_idx" ON "Notification"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "BreakfastReportSnapshot_serviceDate_key" ON "BreakfastReportSnapshot"("serviceDate");

-- CreateIndex
CREATE UNIQUE INDEX "Document_number_key" ON "Document"("number");

-- CreateIndex
CREATE INDEX "Document_stayId_issuedAt_idx" ON "Document"("stayId", "issuedAt");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_entityId_createdAt_idx" ON "AuditLog"("entityType", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_actorId_createdAt_idx" ON "AuditLog"("actorId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ScheduledJobRun_type_serviceDate_key" ON "ScheduledJobRun"("type", "serviceDate");

-- AddForeignKey
ALTER TABLE "EmployeeProfile" ADD CONSTRAINT "EmployeeProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuthSession" ADD CONSTRAINT "AuthSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Stay" ADD CONSTRAINT "Stay_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StayGuest" ADD CONSTRAINT "StayGuest_stayId_fkey" FOREIGN KEY ("stayId") REFERENCES "Stay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StayGuest" ADD CONSTRAINT "StayGuest_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_stayId_fkey" FOREIGN KEY ("stayId") REFERENCES "Stay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CleaningTask" ADD CONSTRAINT "CleaningTask_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CleaningTask" ADD CONSTRAINT "CleaningTask_stayId_roomId_fkey" FOREIGN KEY ("stayId", "roomId") REFERENCES "Stay"("id", "roomId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CleaningTask" ADD CONSTRAINT "CleaningTask_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CleaningTask" ADD CONSTRAINT "CleaningTask_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutReport" ADD CONSTRAINT "CheckoutReport_stayId_roomId_fkey" FOREIGN KEY ("stayId", "roomId") REFERENCES "Stay"("id", "roomId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutReport" ADD CONSTRAINT "CheckoutReport_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutReport" ADD CONSTRAINT "CheckoutReport_reportedByUserId_fkey" FOREIGN KEY ("reportedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutReport" ADD CONSTRAINT "CheckoutReport_reviewedByUserId_fkey" FOREIGN KEY ("reviewedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramLinkCode" ADD CONSTRAINT "TelegramLinkCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_stayId_fkey" FOREIGN KEY ("stayId") REFERENCES "Stay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_issuedById_fkey" FOREIGN KEY ("issuedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Prisma cannot express partial indexes, CHECKs or deferred cross-row checks.
CREATE UNIQUE INDEX "Stay_one_active_room" ON "Stay" ("roomId") WHERE "status" = 'ACTIVE';
CREATE UNIQUE INDEX "StayGuest_one_primary" ON "StayGuest" ("stayId") WHERE "isPrimary";
CREATE UNIQUE INDEX "CheckoutReport_one_pending" ON "CheckoutReport" ("stayId") WHERE "status" = 'PENDING';
CREATE UNIQUE INDEX "CleaningTask_one_full_per_stay" ON "CleaningTask" ("stayId")
  WHERE "type" = 'FULL_CLEANING' AND "stayId" IS NOT NULL;

ALTER TABLE "Room" ADD CONSTRAINT "Room_valid_inventory" CHECK (
  "number" > 0 AND "floor" > 0 AND "nightlyRate" >= 0 AND "version" >= 0 AND
  (("category" = 'STAFF_ONLY' AND NOT "sellable" AND "capacity" = 0 AND "occupancy" <> 'OCCUPIED')
    OR ("category" <> 'STAFF_ONLY' AND "capacity" > 0))
);
ALTER TABLE "Stay" ADD CONSTRAINT "Stay_valid_dates_money" CHECK (
  "nightlyRate" >= 0 AND "totalAmount" >= 0 AND "plannedCheckOut" > "plannedCheckIn"
  AND ("actualCheckOut" IS NULL OR "actualCheckOut" >= "actualCheckIn")
  AND (("status" = 'CHECKED_OUT' AND "actualCheckOut" IS NOT NULL)
    OR ("status" <> 'CHECKED_OUT' AND "actualCheckOut" IS NULL))
);
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_positive_amount" CHECK ("amount" > 0);
ALTER TABLE "CheckoutReport" ADD CONSTRAINT "CheckoutReport_review_consistency" CHECK (
  ("status" = 'PENDING' AND "reviewedByUserId" IS NULL AND "reviewedAt" IS NULL)
  OR ("status" <> 'PENDING' AND "reviewedByUserId" IS NOT NULL AND "reviewedAt" IS NOT NULL AND "reviewedAt" >= "reportedAt")
);
ALTER TABLE "CleaningTask" ADD CONSTRAINT "CleaningTask_timestamps" CHECK (
  ("status" <> 'IN_PROGRESS' OR "startedAt" IS NOT NULL)
  AND ("status" <> 'COMPLETED' OR ("startedAt" IS NOT NULL AND "completedAt" IS NOT NULL AND "completedAt" >= "startedAt"))
);
ALTER TABLE "BreakfastReportSnapshot" ADD CONSTRAINT "Breakfast_nonnegative" CHECK ("guestCount" >= 0);
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_valid_attempts" CHECK ("attempts" >= 0);
ALTER TABLE "ScheduledJobRun" ADD CONSTRAINT "ScheduledJobRun_valid_attempts" CHECK ("attempts" >= 0);

CREATE FUNCTION validate_active_stay(target_stay UUID) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  stay_row "Stay"%ROWTYPE;
  room_row "Room"%ROWTYPE;
  guest_count INTEGER;
  primary_count INTEGER;
BEGIN
  SELECT * INTO stay_row FROM "Stay" WHERE "id" = target_stay;
  IF NOT FOUND OR stay_row."status" <> 'ACTIVE' THEN RETURN; END IF;
  SELECT * INTO room_row FROM "Room" WHERE "id" = stay_row."roomId" FOR UPDATE;
  IF NOT room_row."sellable" OR room_row."category" = 'STAFF_ONLY' THEN
    RAISE EXCEPTION 'Active stays require a sellable guest room' USING ERRCODE = '23514';
  END IF;
  SELECT COUNT(*), COUNT(*) FILTER (WHERE "isPrimary") INTO guest_count, primary_count
    FROM "StayGuest" WHERE "stayId" = target_stay;
  IF guest_count < 1 OR guest_count > room_row."capacity" OR primary_count <> 1 THEN
    RAISE EXCEPTION 'Active stay requires one primary guest and guest count within room capacity' USING ERRCODE = '23514';
  END IF;
END;
$$;

CREATE FUNCTION check_stay_guests() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  affected RECORD;
BEGIN
  IF TG_TABLE_NAME = 'Stay' THEN
    PERFORM validate_active_stay(NEW."id");
  ELSIF TG_TABLE_NAME = 'Room' THEN
    FOR affected IN SELECT "id" FROM "Stay" WHERE "roomId" = NEW."id" AND "status" = 'ACTIVE' LOOP
      PERFORM validate_active_stay(affected."id");
    END LOOP;
  ELSE
    IF TG_OP <> 'INSERT' THEN PERFORM validate_active_stay(OLD."stayId"); END IF;
    IF TG_OP <> 'DELETE' THEN PERFORM validate_active_stay(NEW."stayId"); END IF;
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "Stay_capacity_guests"
AFTER INSERT OR UPDATE ON "Stay" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION check_stay_guests();
CREATE CONSTRAINT TRIGGER "StayGuest_capacity_guests"
AFTER INSERT OR UPDATE OR DELETE ON "StayGuest" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION check_stay_guests();
CREATE CONSTRAINT TRIGGER "Room_capacity_guests"
AFTER UPDATE ON "Room" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION check_stay_guests();
