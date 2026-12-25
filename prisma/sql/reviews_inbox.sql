-- Delivery reviews + admin inbox (reviews, mailbox_accounts, inbox_messages).
-- Standalone copy of migration 20261224000000_reviews_inbox for manual apply to
-- the shared production DB (obvi8/StackCP). Additive and nullable so the live
-- site keeps working before the Next/PHP code is deployed.
--
-- Safe to run once. If re-running after a partial apply, drop the created tables
-- first (child tables before parents: inbox_messages, reviews, then mailbox_accounts).

CREATE TABLE `reviews` (
  `id`              VARCHAR(191) NOT NULL,
  `invoiceId`       VARCHAR(191) NOT NULL,
  `invoiceNumber`   VARCHAR(20)  NOT NULL,
  `customerCode`    VARCHAR(50)  NULL,
  `rating`          TINYINT      NOT NULL,
  `feedback`        TEXT         NULL,
  `reviewerName`    VARCHAR(160) NULL,
  `destinationCity` VARCHAR(100) NULL,
  `source`          VARCHAR(10)  NOT NULL DEFAULT 'email',
  `createdAt`       DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt`       DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `reviews_invoiceId_key` (`invoiceId`),
  INDEX `idx_reviews_createdAt` (`createdAt`),
  CONSTRAINT `fk_reviews_invoice`
    FOREIGN KEY (`invoiceId`) REFERENCES `invoices`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mailbox_accounts` (
  `id`           VARCHAR(191) NOT NULL,
  `address`      VARCHAR(191) NOT NULL,
  `label`        VARCHAR(80)  NOT NULL,
  `imapHost`     VARCHAR(191) NOT NULL,
  `imapPort`     INT          NOT NULL DEFAULT 993,
  `imapUser`     VARCHAR(191) NOT NULL,
  `imapPassEnc`  TEXT         NOT NULL,
  `enabled`      TINYINT(1)   NOT NULL DEFAULT 1,
  `lastPolledAt` DATETIME(3)  NULL,
  `lastError`    TEXT         NULL,
  `createdAt`    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt`    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `mailbox_accounts_address_key` (`address`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `inbox_messages` (
  `id`         VARCHAR(191) NOT NULL,
  `mailboxId`  VARCHAR(191) NOT NULL,
  `uid`        INT          NOT NULL,
  `messageId`  VARCHAR(255) NULL,
  `fromAddr`   VARCHAR(255) NULL,
  `fromName`   VARCHAR(255) NULL,
  `subject`    VARCHAR(500) NULL,
  `snippet`    VARCHAR(500) NULL,
  `body`       MEDIUMTEXT   NULL,
  `receivedAt` DATETIME(3)  NULL,
  `createdAt`  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_inbox_mailbox_uid` (`mailboxId`, `uid`),
  INDEX `idx_inbox_receivedAt` (`receivedAt`),
  CONSTRAINT `fk_inbox_mailbox`
    FOREIGN KEY (`mailboxId`) REFERENCES `mailbox_accounts`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
