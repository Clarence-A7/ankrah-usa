-- Blog posts: super-admin-authored articles for the public website blog.
-- Standalone copy of migration 20261226000000_blog_posts for manual apply to
-- the shared production DB (obvi8/StackCP). Additive — safe to run once.
--
-- Authored in the dashboard (app/dashboard/admins/blog), rendered by the public
-- PHP site (post.php + api/get_blogs.php). The cover image and any inline body
-- images are stored as base64 data URLs (MEDIUMTEXT / LONGTEXT) so there is no
-- cross-stack file store to provision.

CREATE TABLE `blog_posts` (
  `id`              VARCHAR(191) NOT NULL,
  `slug`            VARCHAR(220) NOT NULL,
  `title`           VARCHAR(200) NOT NULL,
  `subtitle`        VARCHAR(300) NULL,
  `excerpt`         VARCHAR(600) NULL,
  `cover`           MEDIUMTEXT   NULL,
  `body`            LONGTEXT     NOT NULL,
  `metaDescription` VARCHAR(300) NULL,
  `keywords`        VARCHAR(500) NULL,
  `author`          VARCHAR(120) NULL,
  `published`       TINYINT(1)   NOT NULL DEFAULT 1,
  `createdById`     VARCHAR(50)  NULL,
  `createdAt`       DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt`       DATETIME(3)  NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `blog_posts_slug_key` (`slug`),
  INDEX `idx_blog_pub_created` (`published`, `createdAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
