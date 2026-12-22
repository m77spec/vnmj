ALTER TABLE "PaymentReceipt"
ADD COLUMN "emailSentAt" TIMESTAMP(3),
ADD COLUMN "emailAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "emailLastAttemptAt" TIMESTAMP(3),
ADD COLUMN "emailClaimedAt" TIMESTAMP(3),
ADD COLUMN "emailLastError" TEXT;

CREATE INDEX "PaymentReceipt_emailSentAt_emailLastAttemptAt_idx"
ON "PaymentReceipt"("emailSentAt", "emailLastAttemptAt");
