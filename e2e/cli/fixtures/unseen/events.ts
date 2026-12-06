export type Events = {
  signup: { plan: "free" | "pro"; seats: number };
  purchase: { amount: number; coupon?: string };
  newsletter_subscribed: Record<never, never>;
};
