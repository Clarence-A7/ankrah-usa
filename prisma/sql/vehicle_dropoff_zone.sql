-- Standalone copy of 20261219000001_vehicle_dropoff_zone for manual apply on
-- obvi8 (StackCP phpMyAdmin), mirroring the repo's one-SQL-per-migration
-- convention. Apply AFTER zones_jurisdictions.sql.
--
-- Adds the customer-chosen US drop-off hub (zone) to vehicle quote requests.
-- Nullable; legacy rows resolve their zone from the pickup state at read time.
ALTER TABLE `vehicle_quote_requests`
  ADD COLUMN `dropOffZoneId` VARCHAR(191) NULL AFTER `destinationCity`,
  ADD INDEX `idx_vqr_dropoff_zone` (`dropOffZoneId`);
