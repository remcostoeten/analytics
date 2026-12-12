declare module "cloudflare:workers" {
  export const env: {
    REPLAY_BUCKET?: import("@spoar/engine/adapters/replay-bucket").R2Like;
  };
}
