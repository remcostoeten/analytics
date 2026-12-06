export type Events = {
  signup: { plan: "free" | "pro"; seats: number };
  purchase: { amount: number; coupon?: string };
};
