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
