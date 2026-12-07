CREATE TABLE "ScormPackage" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "storagePrefix" TEXT NOT NULL,
    "launchPath" TEXT NOT NULL,
    "manifestIdentifier" TEXT,
    "files" TEXT[] NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "openingId" TEXT NOT NULL,
    "moduleId" TEXT NOT NULL,

    CONSTRAINT "ScormPackage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ScormAttempt" (
    "id" TEXT NOT NULL,
    "cmiData" JSONB NOT NULL DEFAULT '{}',
    "lessonStatus" TEXT NOT NULL DEFAULT 'not attempted',
    "scoreRaw" DOUBLE PRECISION,
    "totalTime" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "scormPackageId" TEXT NOT NULL,

    CONSTRAINT "ScormAttempt_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ScormLaunchSession" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "totalTimeBase" TEXT NOT NULL DEFAULT '0000:00:00.00',
    "enrollmentId" TEXT NOT NULL,
    "scormPackageId" TEXT NOT NULL,

    CONSTRAINT "ScormLaunchSession_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ScormPackage_openingId_moduleId_key"
ON "ScormPackage"("openingId", "moduleId");
CREATE INDEX "ScormPackage_moduleId_idx"
ON "ScormPackage"("moduleId");
CREATE UNIQUE INDEX "ScormAttempt_enrollmentId_scormPackageId_key"
ON "ScormAttempt"("enrollmentId", "scormPackageId");
CREATE INDEX "ScormAttempt_scormPackageId_idx"
ON "ScormAttempt"("scormPackageId");
CREATE UNIQUE INDEX "ScormLaunchSession_tokenHash_key"
ON "ScormLaunchSession"("tokenHash");
CREATE INDEX "ScormLaunchSession_expiresAt_idx"
ON "ScormLaunchSession"("expiresAt");

ALTER TABLE "ScormPackage"
ADD CONSTRAINT "ScormPackage_openingId_fkey"
FOREIGN KEY ("openingId") REFERENCES "CourseOpening"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScormPackage"
ADD CONSTRAINT "ScormPackage_moduleId_fkey"
FOREIGN KEY ("moduleId") REFERENCES "Module"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScormAttempt"
ADD CONSTRAINT "ScormAttempt_enrollmentId_fkey"
FOREIGN KEY ("enrollmentId") REFERENCES "Enrollment"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScormAttempt"
ADD CONSTRAINT "ScormAttempt_scormPackageId_fkey"
FOREIGN KEY ("scormPackageId") REFERENCES "ScormPackage"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScormLaunchSession"
ADD CONSTRAINT "ScormLaunchSession_enrollmentId_fkey"
FOREIGN KEY ("enrollmentId") REFERENCES "Enrollment"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScormLaunchSession"
ADD CONSTRAINT "ScormLaunchSession_scormPackageId_fkey"
FOREIGN KEY ("scormPackageId") REFERENCES "ScormPackage"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
