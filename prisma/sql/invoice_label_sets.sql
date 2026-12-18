-- Frozen QR-label sets for invoices (save / reprint the same labels).
--
-- Standalone copy of migration 20261218010000_invoice_label_sets for manual
-- apply to the shared production DB (obvi8). Run this AFTER the `invoices` table
-- exists (it always does).
--
-- The first time "Label" is clicked for an invoice, the generated per-piece
-- label set is saved here as JSON. Every later reprint renders this saved set
-- verbatim, so a reprint matches the stickers already on the boxes even if the
-- invoice's items are edited afterward. A super-admin can force a regenerate
-- (overwrites `payload`, stamps `regeneratedAt`).
--
-- Additive: one new table, no changes to existing tables. Safe to run once.

CREATE TABLE `invoice_label_sets` (
  `id`            VARCHAR(191) NOT NULL,
  `invoiceId`     VARCHAR(191) NOT NULL,
  `payload`       MEDIUMTEXT   NOT NULL,
  `pieceCount`    INT          NOT NULL DEFAULT 0,
  `generatedById` VARCHAR(50)  NULL,
  `generatedAt`   DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `regeneratedAt` DATETIME(3)  NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `invoice_label_sets_invoiceId_key` (`invoiceId`),
  CONSTRAINT `invoice_label_sets_invoiceId_fkey`
    FOREIGN KEY (`invoiceId`) REFERENCES `invoices` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
