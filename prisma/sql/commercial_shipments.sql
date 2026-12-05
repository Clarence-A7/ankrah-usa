-- Commercial vs personal shipments: content type + declared value on each
-- invoice. Standalone copy for manual apply to the shared production DB
-- (Aiven). Additive and nullable so the live checkout keeps working before the
-- PHP/web/app code is deployed.
--
-- The ad-valorem rate/minimum/label live in `app_settings`
-- (commercial_rate / commercial_min / commercial_label), seeded on first save
-- from the admin Settings page; no schema change needed for those.
--
-- Safe to run once. If re-running after a partial apply, drop the added
-- columns first or guard with IF NOT EXISTS as your client allows.

ALTER TABLE `invoices`
  ADD COLUMN `contentType`   VARCHAR(16)   NULL DEFAULT 'personal',
  ADD COLUMN `declaredValue` DECIMAL(12,2) NULL;
