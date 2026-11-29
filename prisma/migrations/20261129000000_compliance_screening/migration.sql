-- Compliance: OFAC/CSL denied-party screening + ID-check & KYB attestations.
-- Additive, nullable, and defaulted so the live app and PHP keep working.

ALTER TABLE `invoices`
  ADD COLUMN `screeningStatus`       VARCHAR(20)  NULL DEFAULT 'pending',
  ADD COLUMN `screeningCheckedAt`    DATETIME(3)  NULL,
  ADD COLUMN `screeningReviewedById` VARCHAR(50)  NULL,
  ADD COLUMN `screeningReviewedAt`   DATETIME(3)  NULL,
  ADD COLUMN `idCheckStatus`         VARCHAR(20)  NULL DEFAULT 'not_required',
  ADD COLUMN `idCheckedById`         VARCHAR(50)  NULL,
  ADD COLUMN `idCheckedAt`           DATETIME(3)  NULL;

-- Grandfather existing (in-flight) shipments so the dispatch gate only holds
-- NEW or genuinely-flagged bookings, never shipments already moving.
UPDATE `invoices`
   SET `screeningStatus` = 'cleared'
 WHERE `screeningStatus` IS NULL OR `screeningStatus` = 'pending';

CREATE INDEX `idx_invoices_screeningStatus` ON `invoices` (`screeningStatus`);

CREATE TABLE `screening_results` (
  `id`           VARCHAR(191) NOT NULL,
  `invoiceId`    VARCHAR(191) NOT NULL,
  `subjectType`  VARCHAR(16)  NOT NULL,
  `nameScreened` VARCHAR(200) NOT NULL,
  `country`      VARCHAR(100) NULL,
  `source`       VARCHAR(20)  NOT NULL DEFAULT 'CSL',
  `matchStatus`  VARCHAR(16)  NOT NULL,
  `topScore`     DECIMAL(4,3) NULL,
  `matchName`    VARCHAR(255) NULL,
  `matchList`    VARCHAR(120) NULL,
  `payload`      TEXT         NULL,
  `screenedAt`   DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `idx_screening_invoice` (`invoiceId`),
  INDEX `idx_screening_matchStatus` (`matchStatus`),
  CONSTRAINT `fk_screening_invoice`
    FOREIGN KEY (`invoiceId`) REFERENCES `invoices`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `business_verifications` (
  `id`                  VARCHAR(191) NOT NULL,
  `customerCode`        VARCHAR(50)  NOT NULL,
  `businessName`        VARCHAR(200) NOT NULL,
  `ein`                 VARCHAR(20)  NULL,
  `stateOfRegistration` VARCHAR(50)  NULL,
  `representativeName`  VARCHAR(200) NULL,
  `status`              VARCHAR(16)  NOT NULL DEFAULT 'unverified',
  `verifiedById`        VARCHAR(50)  NULL,
  `verifiedAt`          DATETIME(3)  NULL,
  `notes`               TEXT         NULL,
  `createdAt`           DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt`           DATETIME(3)  NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_biz_customerCode` (`customerCode`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
