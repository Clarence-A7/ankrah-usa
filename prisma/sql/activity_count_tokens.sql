-- Activity-count bearer tokens (super-admin Home Screen widget).
-- Standalone copy of migration 20261221000000_activity_count_tokens for manual
-- apply to the shared production DB (obvi8/StackCP). Additive: one new table,
-- no changes to existing tables. Safe to run once.
--
-- A row is a revocable, read-only token that lets an off-session client (an iOS
-- Scriptable widget) read /api/activity/counts. The raw token is shown once at
-- creation; only its SHA-256 (hex) lives here. Revoking kills a leaked token.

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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
