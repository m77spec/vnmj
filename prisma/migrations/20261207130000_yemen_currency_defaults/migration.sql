ALTER TABLE "CourseOpening" ALTER COLUMN "currency" SET DEFAULT 'YER';
ALTER TABLE "Payment" ALTER COLUMN "currency" SET DEFAULT 'YER';
ALTER TABLE "FinanceExpense" ALTER COLUMN "currency" SET DEFAULT 'YER';
ALTER TABLE "RefundRequest" ALTER COLUMN "currency" SET DEFAULT 'YER';
ALTER TABLE "Currency" ALTER COLUMN "rate" TYPE DECIMAL(18,8);

INSERT INTO "Currency" ("code", "symbol", "nameAr", "nameEn", "rate", "isBase", "createdAt", "updatedAt")
SELECT 'YER', 'ر.ي', 'ريال يمني', 'Yemeni Rial', 1, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "Currency");
