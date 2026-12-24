-- Per-collect face verification for contracted carriers.
--
-- Extends the contracted-carrier module (20261211000000_contracted_carrier) with
-- an arrival-selfie face match at every pickup: the driver's enrolment selfie is
-- compared to a fresh selfie on each collect. A failed or uncertain match can
-- hold that pickup for admin approval, and an admin can override a single held
-- collect. The match verdict + model rationale are stored per arrival selfie so
-- the admin can review every decision.
--
-- All columns are additive and nullable, so the live pickup flow keeps working
-- before the app code is deployed.

ALTER TABLE `carrier_dispatches`
  ADD COLUMN `heldInvoiceId`     VARCHAR(191) NULL,
  ADD COLUMN `heldAt`            DATETIME(3)  NULL,
  ADD COLUMN `overrideInvoiceId` VARCHAR(191) NULL,
  ADD COLUMN `overrideById`      VARCHAR(50)  NULL,
  ADD COLUMN `overrideAt`        DATETIME(3)  NULL;

ALTER TABLE `pickup_verifications`
  ADD COLUMN `matchVerdict`   VARCHAR(16) NULL,
  ADD COLUMN `matchRationale` TEXT        NULL,
  ADD COLUMN `matchCheckedAt` DATETIME(3) NULL;
