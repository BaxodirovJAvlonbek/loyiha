-- History list and date/method/status filters; no historical records are rewritten.
CREATE INDEX "Payment_transactionAt_idx" ON "Payment"("transactionAt");
CREATE INDEX "Payment_method_status_transactionAt_idx" ON "Payment"("method", "status", "transactionAt");
