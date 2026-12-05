-- Commercial vs personal shipments: content type + declared value on each
-- invoice. Additive and nullable so the live checkout keeps working pre-deploy.
-- The ad-valorem rate/min/label live in `app_settings` (commercial_rate /
-- commercial_min / commercial_label); no schema change needed for those.

ALTER TABLE `invoices`
  ADD COLUMN `contentType`   VARCHAR(16)   NULL DEFAULT 'personal',
  ADD COLUMN `declaredValue` DECIMAL(12,2) NULL;
