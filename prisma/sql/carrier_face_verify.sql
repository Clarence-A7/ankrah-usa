-- Per-collect face verification for contracted carriers.
--
-- Standalone copy of migration 20261217000000_carrier_face_verify for manual
-- apply to the shared production DB (Aiven). Run this AFTER contracted_carrier.sql
-- (the carrier_dispatches / pickup_verifications tables must already exist).
--
-- Adds an arrival-selfie face match at every pickup: the driver's enrolment
-- selfie is compared to a fresh selfie on each collect. A failed or uncertain
-- match can hold that pickup for admin approval, and an admin can override a
-- single held collect. The match verdict + model rationale are stored per
-- arrival selfie for review.
--
-- All columns are additive and nullable, so the live pickup flow keeps working
-- before the app/web code is deployed. Safe to run once.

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
