CREATE TABLE "PaymentReceipt" (
    "id" TEXT NOT NULL,
    "receiptNumber" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "studentEmail" TEXT NOT NULL,
    "courseTitleAr" TEXT NOT NULL,
    "courseTitleEn" TEXT NOT NULL,
    "openingNameAr" TEXT,
    "openingNameEn" TEXT,
    "amount" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "paymentMethod" TEXT,
    "paymentProvider" TEXT NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "storageKey" TEXT NOT NULL,
    "deliveredAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentReceipt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PaymentReceipt_receiptNumber_key" ON "PaymentReceipt"("receiptNumber");
CREATE UNIQUE INDEX "PaymentReceipt_paymentId_key" ON "PaymentReceipt"("paymentId");
CREATE INDEX "PaymentReceipt_studentId_paidAt_idx" ON "PaymentReceipt"("studentId", "paidAt");
CREATE INDEX "PaymentReceipt_paidAt_idx" ON "PaymentReceipt"("paidAt");

ALTER TABLE "PaymentReceipt"
    ADD CONSTRAINT "PaymentReceipt_paymentId_fkey"
    FOREIGN KEY ("paymentId") REFERENCES "Payment"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PaymentReceipt"
    ADD CONSTRAINT "PaymentReceipt_studentId_fkey"
    FOREIGN KEY ("studentId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
