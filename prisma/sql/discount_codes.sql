-- Discount codes: super-admin codes customers apply at checkout.
-- Standalone copy of migration 20261204000000_discount_codes for manual apply
-- to the shared production DB (Aiven). Additive and nullable so the live
-- checkout keeps working before the PHP/web/app code is deployed.
--
-- Safe to run once. If re-running after a partial apply, drop the created
-- objects first or guard with IF NOT EXISTS as your client allows.

ALTER TABLE `invoices` ADD COLUMN `discountCode` VARCHAR(40) NULL;

CREATE TABLE `discount_codes` (
  `id`             VARCHAR(191) NOT NULL,
  `code`           VARCHAR(40)  NOT NULL,
  `type`           VARCHAR(10)  NOT NULL DEFAULT 'percent',
  `value`          DECIMAL(10,2) NOT NULL,
  `label`          VARCHAR(60)  NOT NULL DEFAULT 'Discount',
  `active`         TINYINT(1)   NOT NULL DEFAULT 1,
  `minSubtotal`    DECIMAL(10,2) NULL,
  `startDate`      DATETIME(3)  NULL,
  `endDate`        DATETIME(3)  NULL,
  `onePerCustomer` TINYINT(1)   NOT NULL DEFAULT 1,
  `createdById`    VARCHAR(50)  NULL,
  `createdAt`      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt`      DATETIME(3)  NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `discount_codes_code_key` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `discount_code_redemptions` (
  `id`          VARCHAR(191) NOT NULL,
  `codeId`      VARCHAR(191) NOT NULL,
  `customerKey` VARCHAR(120) NOT NULL,
  `invoiceId`   VARCHAR(40)  NULL,
  `redeemedAt`  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_redemption_code_customer` (`codeId`, `customerKey`),
  INDEX `idx_redemption_code` (`codeId`),
  CONSTRAINT `fk_redemption_code`
    FOREIGN KEY (`codeId`) REFERENCES `discount_codes`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
