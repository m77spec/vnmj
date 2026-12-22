ALTER TABLE "CourseOpening"
ADD COLUMN "reservationDeposit" DECIMAL(10,2) NOT NULL DEFAULT 0;

ALTER TABLE "Enrollment"
ADD COLUMN "reservationDepositPaid" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "reservationDepositPaidAt" TIMESTAMP(3);
