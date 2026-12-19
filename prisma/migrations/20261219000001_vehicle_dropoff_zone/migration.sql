-- Vehicle quote requests: the US consolidation hub (zone) the customer chose to
-- drop the vehicle at. Scopes a request to a zone admin's dashboard and keys the
-- booked invoice's zone. Nullable — legacy rows fall back to the zone that owns
-- the pickup state. Depends on the zones table from 20261219000000_zones_jurisdictions.
ALTER TABLE `vehicle_quote_requests`
  ADD COLUMN `dropOffZoneId` VARCHAR(191) NULL AFTER `destinationCity`,
  ADD INDEX `idx_vqr_dropoff_zone` (`dropOffZoneId`);
