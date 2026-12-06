type NoProps = Record<never, never>;

enum Tier {
  Free = "free",
  Team = "team",
}

export interface Events {
  checkout: {
    total: number;
    currency: "EUR" | "USD";
    coupon?: string;
    gift: boolean;
    referrer: string | null;
    tier?: Tier;
  };
  search: { query: string; filters: string[]; context: { page: number }; at: Date };
  opened: NoProps;
  closed: {};
  loose: { payload: unknown; extra: any };
}
