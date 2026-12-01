/** How long a player must wait before gifting the same friend again. */
export const GIFT_COOLDOWN_SECONDS = 24 * 60 * 60;

export const giftReadyAt = (sentAt: Date) =>
  Math.ceil(sentAt.getTime() / 1000 + GIFT_COOLDOWN_SECONDS);

/** Most unclaimed gifts a player may be holding. */
export const MAX_PENDING_GIFTS = 20;
