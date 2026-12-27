declare module "cloudflare:workers" {
  export const env: {
    REPLAY_BUCKET?: import("@spoar/engine/adapters/replay-bucket").R2Like;
    HYPERDRIVE?: { connectionString: string };
    INGEST_LIMIT?: import("./binding-limiter").LimitBinding;
    READ_LIMIT?: import("./binding-limiter").LimitBinding;
    REPLAY_LIMIT?: import("./binding-limiter").LimitBinding;
    SCHEDULER?: { getByName: (name: string) => { fetch: (url: string) => Promise<Response> } };
  };
}
