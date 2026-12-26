-- CreateTable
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
  `published`       BOOLEAN      NOT NULL DEFAULT true,
  `createdById`     VARCHAR(50)  NULL,
  `createdAt`       DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt`       DATETIME(3)  NOT NULL,

  UNIQUE INDEX `blog_posts_slug_key`(`slug`),
  INDEX `idx_blog_pub_created`(`published`, `createdAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
