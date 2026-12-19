-- Zone-scoped consolidation jurisdictions.
-- Extends `zones` with a number (invoice-number prefix) + facility, and tags
-- `users` and `invoices` with their consolidation zone. Every column is
-- nullable and every statement additive, so this is safe to apply to a live DB.
--
-- Apply to obvi8 (phpMyAdmin → SQL) with the schema change, then the backfill.

-- 1. Zone: invoice-prefix number + facility (consolidation hub / surcharge origin)
ALTER TABLE `zones`
  ADD COLUMN `number` INT NULL,
  ADD COLUMN `facilityName` VARCHAR(160) NULL,
  ADD COLUMN `facilityAddress` VARCHAR(512) NULL,
  ADD COLUMN `facilityLat` DECIMAL(10,7) NULL,
  ADD COLUMN `facilityLng` DECIMAL(10,7) NULL;

-- MySQL allows multiple NULLs under a UNIQUE index, so existing (number=NULL)
-- zones are fine; the zone editor assigns a unique number per zone.
ALTER TABLE `zones`
  ADD UNIQUE INDEX `zones_number_key` (`number`);

-- 2. Origin-admin → zone assignment
ALTER TABLE `users`
  ADD COLUMN `zoneId` VARCHAR(191) NULL;
ALTER TABLE `users`
  ADD INDEX `idx_users_zoneId` (`zoneId`);

-- 3. Invoice → zone (set at creation; drives per-zone admin scoping)
ALTER TABLE `invoices`
  ADD COLUMN `zoneId` VARCHAR(191) NULL;
ALTER TABLE `invoices`
  ADD INDEX `idx_invoices_zoneId` (`zoneId`);

-- 4. Backfill: attribute every existing invoice to the zone whose `states` JSON
--    array contains its pickup state (2-letter, uppercased). Invoices whose
--    state matches no zone stay NULL (visible to super_admin only).
UPDATE `invoices` i
JOIN `zones` z
  ON JSON_CONTAINS(z.`states`, JSON_QUOTE(UPPER(LEFT(TRIM(i.`pickupState`), 2))))
SET i.`zoneId` = z.`id`
WHERE i.`pickupState` IS NOT NULL
  AND i.`pickupState` <> ''
  AND i.`zoneId` IS NULL;
