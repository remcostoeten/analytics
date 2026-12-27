import type { LiveChannel, LiveServerMessage } from "@spoar/contract";
import { noop } from "@spoar/shared/noop";
import type { Nullable } from "@spoar/shared/semantic";

import { catchUp } from "./hub";
import type { LiveBackend } from "./route";
import { closeCodes, openLive } from "./service";
import type { LiveGrant } from "./service";

export type RelayState = {
  id: string;
  project: string;
  openedAt: number;
  closed: boolean;
  grant: Nullable<LiveGrant>;
  // A cursor for `events` and `logs`, a digest of the last snapshot for `visitors` and `sessions`.
  topics: Partial<Record<LiveChannel, Nullable<string>>>;
};

export type RelaySocket = {
  send: (data: string) => void;
  close: (code: number, reason: string) => void;
  serializeAttachment: (state: RelayState) => void;
  deserializeAttachment: () => Nullable<RelayState>;
};

const channels = [
  "events",
  "logs",
  "visitors",
  "sessions",
] as const satisfies readonly LiveChannel[];

type Peer = {
  socket: RelaySocket;
  state: RelayState;
};

type Batch = {
  message: LiveServerMessage;
  mark: Nullable<string>;
};

/**
 * @name createRelay
 * @description The live protocol for a host that keeps neither timers nor memory between messages,
 * such as a hibernating Durable Object. Each socket carries its own state as an attachment.
 * `receive` answers a client message, and `tick` closes late and expired sockets and publishes new
 * batches and changed snapshots, reading each distinct topic once. `tick` answers whether another
 * one is needed. Calls run one after the other, so two messages never overwrite each other's state.
 *
 * @example
 * const relay = createRelay(backend);
 * relay.open(socket, "docs");
 * await relay.receive(socket, '{"type":"auth","token":"wt_..."}');
 * if (await relay.tick(sockets)) await storage.setAlarm(Date.now() + 5_000);
 */
export function createRelay(backend: LiveBackend) {
  const { access, sources, authMs } = backend;
  let queue: Promise<unknown> = Promise.resolve();

  function serial<Value>(work: () => Promise<Value>) {
    const next = queue.then(work);
    queue = next.catch(noop);
    return next;
  }

  function emit(socket: RelaySocket, message: LiveServerMessage) {
    try {
      socket.send(JSON.stringify(message));
    } catch {
      noop();
    }
  }

  function shut(peer: Peer, code: number, reason: string) {
    peer.state.closed = true;
    peer.state.topics = {};
    try {
      peer.socket.close(code, reason);
    } catch {
      noop();
    }
  }

  async function markOf(message: LiveServerMessage, after: Nullable<string>) {
    if (message.type === "events" || message.type === "logs") return message.cursor;
    if (message.type === "visitors" || message.type === "sessions") {
      return access.hasher.sha256(JSON.stringify(message.data));
    }
    return after;
  }

  function open(socket: RelaySocket, project: string) {
    socket.serializeAttachment({
      id: crypto.randomUUID(),
      project,
      openedAt: access.clock().getTime(),
      closed: false,
      grant: null,
      topics: {},
    });
  }

  async function answer(socket: RelaySocket, text: string) {
    const state = socket.deserializeAttachment();
    if (!state || state.closed) return;
    const peer = { socket, state };
    const live = openLive(
      {
        id: state.id,
        project: state.project,
        send: (message) => emit(socket, message),
        close: (code, reason) => shut(peer, code, reason),
      },
      {
        access,
        authMs,
        session: state.grant,
        later: () => noop,
        hub: {
          join: async (subscription) => {
            const message = await catchUp(sources, subscription);
            subscription.send(message);
            state.topics[subscription.channel] = await markOf(message, subscription.after);
          },
          leave: (_, channel) => {
            if (channel) delete state.topics[channel];
          },
        },
      },
    );
    await live.receive(text);
    state.grant = live.grant();
    socket.serializeAttachment(state);
  }

  async function read(peer: Peer, channel: LiveChannel, mark: Nullable<string>): Promise<Batch> {
    const message = await catchUp(sources, {
      id: peer.state.id,
      project: peer.state.project,
      channel,
      detailed: peer.state.grant?.detailed ?? false,
      after: mark,
      send: noop,
    });
    return { message, mark: await markOf(message, mark) };
  }

  async function publish(peers: Peer[]) {
    const reads = new Map<string, Promise<Batch>>();
    for (const peer of peers) {
      for (const channel of channels) {
        const mark = peer.state.topics[channel];
        if (mark === undefined) continue;
        const streamed = channel === "events" || channel === "logs";
        const key = [channel, peer.state.grant?.detailed, streamed ? mark : ""].join("\u0000");
        const pending = reads.get(key) ?? read(peer, channel, streamed ? mark : null);
        reads.set(key, pending);
        const batch = await pending;
        const { message } = batch;
        const quiet =
          message.type === "events" || message.type === "logs"
            ? message.data.length === 0
            : message.type !== "error" && batch.mark === mark;
        if (!quiet) emit(peer.socket, message);
        if (message.type !== "error") peer.state.topics[channel] = batch.mark;
      }
    }
  }

  async function run(sockets: RelaySocket[]) {
    const now = access.clock().getTime();
    const peers: Peer[] = [];
    for (const socket of sockets) {
      const state = socket.deserializeAttachment();
      if (!state || state.closed) continue;
      const peer = { socket, state };
      const expiresAt = state.grant?.expiresAt;
      if (!state.grant && now - state.openedAt >= authMs) {
        shut(peer, closeCodes.unauthorized, "Send auth first");
      } else if (expiresAt && now >= Date.parse(expiresAt)) {
        shut(peer, closeCodes.expired, "The token expired");
      }
      peers.push(peer);
    }
    await publish(peers.filter((peer) => !peer.state.closed));
    for (const { socket, state } of peers) socket.serializeAttachment(state);
    return peers.some(
      ({ state }) =>
        !state.closed &&
        (!state.grant || state.grant.expiresAt !== null || Object.keys(state.topics).length > 0),
    );
  }

  return {
    open,
    receive: (socket: RelaySocket, text: string) => serial(() => answer(socket, text)),
    tick: (sockets: RelaySocket[]) => serial(() => run(sockets)),
  };
}
