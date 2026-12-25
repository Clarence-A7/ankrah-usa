-- Feed posts: super-admin-authored updates shown on the registered-customer
-- portal's post-login "Updates" feed (news | promo | photo | tip).
-- Standalone copy of migration 20261225000000_feed_posts for manual apply to
-- the shared production DB (obvi8/StackCP). Additive — safe to run once.
--
-- Images are stored inline as base64 data URLs (MEDIUMTEXT) so there is no
-- cross-stack file store to provision. Read by the PHP portal (api/get_feed.php)
-- and written by the dashboard (app/dashboard/admins/news).

CREATE TABLE `feed_posts` (
  `id`          VARCHAR(191) NOT NULL,
  `type`        VARCHAR(16)  NOT NULL DEFAULT 'news',
  `title`       VARCHAR(200) NOT NULL,
  `body`        TEXT         NULL,
  `image`       MEDIUMTEXT   NULL,
  `linkUrl`     VARCHAR(500) NULL,
  `linkLabel`   VARCHAR(60)  NULL,
  `pinned`      TINYINT(1)   NOT NULL DEFAULT 0,
  `published`   TINYINT(1)   NOT NULL DEFAULT 1,
  `createdById` VARCHAR(50)  NULL,
  `createdAt`   DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt`   DATETIME(3)  NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_feed_pub_created` (`published`, `createdAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
