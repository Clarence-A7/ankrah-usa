-- Contracted-carrier drop-off + per-item origin receipt.
--
-- carrier_dispatches: the drop-off facility snapshot the run must be delivered to,
-- plus the driver's delivery CLAIM (timestamp + best-effort location; the POD photo
-- is a pickup_verifications row of kind 'dropoff_pod'). The run only truly completes
-- when an admin confirms receipt per item.
--
-- items: receivedQuantity records the pieces an admin confirmed received at origin
-- (per-item Mark as Received). Below `quantity` on a received invoice = a short count.
--
-- Additive + safe: all new columns are nullable or have defaults. Run once.

ALTER TABLE `carrier_dispatches`
  ADD COLUMN `dropoffName`    VARCHAR(191)  NULL,
  ADD COLUMN `dropoffAddress` VARCHAR(512)  NULL,
  ADD COLUMN `deliveredAt`    DATETIME(3)   NULL,
  ADD COLUMN `deliveryLat`    DECIMAL(10,7) NULL,
  ADD COLUMN `deliveryLng`    DECIMAL(10,7) NULL;

ALTER TABLE `items`
  ADD COLUMN `receivedQuantity` INT NOT NULL DEFAULT 0;
