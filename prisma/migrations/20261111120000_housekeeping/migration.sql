ALTER TABLE "CleaningTask"
  ADD COLUMN "completedById" UUID,
  ADD COLUMN "inspectedAt" TIMESTAMPTZ(3),
  ADD COLUMN "inspectedById" UUID,
  ADD COLUMN "notes" VARCHAR(2000),
  ADD COLUMN "cancellationReason" VARCHAR(40),
  ADD COLUMN "previousCleanliness" "Cleanliness";
ALTER TABLE "CleaningTask" ADD CONSTRAINT "CleaningTask_completedById_fkey"
  FOREIGN KEY ("completedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CleaningTask" ADD CONSTRAINT "CleaningTask_inspectedById_fkey"
  FOREIGN KEY ("inspectedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "CleaningTask_one_in_progress_room" ON "CleaningTask"("roomId") WHERE status = 'IN_PROGRESS';
ALTER TABLE "CleaningTask" ADD CONSTRAINT "CleaningTask_inspection_consistency" CHECK (
  ("inspectedAt" IS NULL AND "inspectedById" IS NULL) OR
  ("inspectedAt" IS NOT NULL AND "inspectedById" IS NOT NULL AND status = 'COMPLETED' AND type = 'FULL_CLEANING' AND "completedAt" IS NOT NULL AND "inspectedAt" >= "completedAt")
);
