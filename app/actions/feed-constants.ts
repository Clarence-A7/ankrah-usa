// Shared constants/types for the customer Updates feed. Kept out of
// feed-posts.ts because that is a "use server" module, which may only export
// async functions (not runtime values like this array).

export const FEED_TYPES = ["news", "promo", "photo", "tip"] as const;
export type FeedType = (typeof FEED_TYPES)[number];
