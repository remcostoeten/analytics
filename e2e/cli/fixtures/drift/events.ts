export type Events = {
  signup: { plan: "free" | "team"; seats: string };
  newsletter_subscribed: Record<never, never>;
};
