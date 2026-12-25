-- Activity-count bearer tokens: revocable, read-only tokens that let an
-- off-session client (an iOS Scriptable Home Screen widget) read the
-- super-admin activity COUNTS endpoint (/api/activity/counts). The raw token
-- is shown once at creation; only its SHA-256 (hex) is stored here.
--
-- Additive: one new table, no changes to existing tables. Safe to run once.

CREATE TABLE `activity_count_tokens` (
  `id`         VARCHAR(191) NOT NULL,
  `userId`     VARCHAR(191) NOT NULL,
  `tokenHash`  VARCHAR(64)  NOT NULL,
  `label`      VARCHAR(80)  NOT NULL,
  `createdAt`  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `lastUsedAt` DATETIME(3)  NULL,
  `revokedAt`  DATETIME(3)  NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `activity_count_tokens_tokenHash_key` (`tokenHash`),
  INDEX `idx_act_tokens_userId` (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
