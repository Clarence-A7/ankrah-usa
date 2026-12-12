-- Contracted-carrier pickup module: ad-hoc carriers engaged per trip, accessed
-- via a one-time tokenized link, with driver photo/license/location captures and
-- an accepted agreement + COI on record.
--
-- Standalone copy of migration 20261211000000_contracted_carrier for manual apply
-- to the shared production DB (Aiven). Additive and nullable so the live pickup
-- flow keeps working before the app/web code is deployed. Safe to run once.

CREATE TABLE `carrier_dispatches` (
  `id`                     VARCHAR(191)  NOT NULL,
  `tokenHash`              VARCHAR(64)   NOT NULL,
  `status`                 VARCHAR(20)   NOT NULL DEFAULT 'pending_accept',
  `carrierCompany`         VARCHAR(160)  NULL,
  `driverName`             VARCHAR(120)  NOT NULL,
  `driverPhone`            VARCHAR(40)   NOT NULL,
  `driverEmail`            VARCHAR(160)  NOT NULL,
  `driverPhotoUrl`         MEDIUMTEXT    NOT NULL,
  `driverLicenseUrl`       MEDIUMTEXT    NULL,
  `driverLicenseBackUrl`   MEDIUMTEXT    NULL,
  `mcDotNumber`            VARCHAR(40)   NULL,
  `truckMake`              VARCHAR(60)   NULL,
  `truckModel`             VARCHAR(60)   NULL,
  `truckColor`             VARCHAR(40)   NULL,
  `plate`                  VARCHAR(20)   NOT NULL,
  `vin`                    VARCHAR(20)   NULL,
  `coiUrl`                 MEDIUMTEXT    NULL,
  `coiInsurer`             VARCHAR(160)  NULL,
  `coiPolicyNumber`        VARCHAR(80)   NULL,
  `coiExpiry`              DATETIME(3)   NULL,
  `agreedAmount`           DECIMAL(10,2) NULL,
  `agreementStatus`        VARCHAR(16)   NOT NULL DEFAULT 'pending',
  `agreementVersion`       VARCHAR(20)   NULL,
  `agreementText`          TEXT          NULL,
  `agreementAcceptedAt`    DATETIME(3)   NULL,
  `agreementIp`            VARCHAR(64)   NULL,
  `licensePhotoUrl`        MEDIUMTEXT    NULL,
  `lastSelfieAt`           DATETIME(3)   NULL,
  `otpHash`                VARCHAR(64)   NULL,
  `otpExpiresAt`           DATETIME(3)   NULL,
  `otpAttempts`            INT           NOT NULL DEFAULT 0,
  `revokedAt`              DATETIME(3)   NULL,
  `supersededByDispatchId` VARCHAR(191)  NULL,
  `createdById`            VARCHAR(50)   NOT NULL,
  `createdAt`              DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `expiresAt`              DATETIME(3)   NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `carrier_dispatches_tokenHash_key` (`tokenHash`),
  INDEX `carrier_dispatches_status_idx` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `pickup_verifications` (
  `id`                VARCHAR(191)  NOT NULL,
  `carrierDispatchId` VARCHAR(191)  NOT NULL,
  `invoiceId`         VARCHAR(191)  NULL,
  `kind`              VARCHAR(20)   NOT NULL,
  `photo`             MEDIUMTEXT    NULL,
  `lat`               DECIMAL(10,7) NULL,
  `lng`               DECIMAL(10,7) NULL,
  `locationDenied`    TINYINT(1)    NOT NULL DEFAULT 0,
  `capturedAt`        DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `idx_pickupverif_dispatch` (`carrierDispatchId`),
  INDEX `idx_pickupverif_invoice` (`invoiceId`),
  CONSTRAINT `fk_pickupverif_dispatch`
    FOREIGN KEY (`carrierDispatchId`) REFERENCES `carrier_dispatches`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE `invoices` ADD COLUMN `carrierDispatchId` VARCHAR(191) NULL;
ALTER TABLE `invoices` ADD INDEX `invoices_carrierDispatchId_idx` (`carrierDispatchId`);
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_carrierDispatchId_fkey`
  FOREIGN KEY (`carrierDispatchId`) REFERENCES `carrier_dispatches`(`id`)
  ON DELETE SET NULL ON UPDATE CASCADE;
