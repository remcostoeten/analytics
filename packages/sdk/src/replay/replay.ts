import type { eventWithTime } from "@rrweb/types";
import type { record } from "@rrweb/record";
import { maxReplaySeq } from "@spoar/contract/limits";
import { noop } from "@spoar/shared/noop";

import { browserStore } from "../core/environment";
import { sessionKey } from "../core/identity";
import { definePlugin } from "../core/plugin-host";
import { maskText, scrubEvent } from "./scrub";
import { replayUrl, sendChunk } from "./upload";
import type { Fetcher } from "@spoar/shared/http";

export type ReplayOptions = {
  sampleRate?: number;
  minDurationMs?: number;
  maskAllText?: boolean;
  maskTextSelector?: string;
  blockSelector?: string;
  random?: () => number;
  fetch?: Fetcher;
  load?: () => Promise<{ record: typeof record }>;
};

type Person = { session: string; visitor: string };
type Saved = { session: string; seq: number; on: boolean };
type Recording = Person & {
  events: eventWithTime[];
  size: number;
  stop: () => void;
  stopped: boolean;
};

const savedKey = "__spoar_replay";
const flushMs = 10_000;
const retryMs = 2000;
const maxTries = 3;
const maxChunkChars = 1_500_000;
const unmasked = "[data-spoar-unmask]";

/**
 * @name replay
 * @description Records the visit so it can be watched next to its events. It loads the rrweb
 * recorder only after `consent.grant()`, for sampled sessions, and sends a chunk every 10 seconds.
 * Page text and form values are masked, unless an element or its parent has `data-spoar-unmask`;
 * `maskAllText: false` shows page text and masks only `maskTextSelector`. Elements under
 * `blockSelector` are left out. Recording stops on opt-out, `reset()`, revoked consent, Do Not Track,
 * Global Privacy Control and when the API refuses a chunk, such as while the project's switch is
 * off.
 *
 * @example
 * createAnalytics({ ...config, consent: "required", plugins: [replay({ sampleRate: 0.5 })] });
 */
export function replay(options: ReplayOptions = {}) {
  const {
    sampleRate = 1,
    minDurationMs = 3000,
    maskAllText = true,
    maskTextSelector = "[data-spoar-mask]",
    blockSelector = "[data-spoar-block]",
    random = Math.random,
  } = options;

  return definePlugin({
    name: "replay",
    setup: (client) => {
      if (typeof document === "undefined") return noop;
      const store = browserStore("sessionStorage");
      const send: Fetcher = options.fetch ?? ((url, init) => fetch(url, init));
      const key = client.key ?? "";
      let person: Person | null = null;
      let current: Recording | null = null;
      let queue = Promise.resolve();
      const seen = new Set<string>();

      function saved(session: string): Saved {
        try {
          const found = JSON.parse(store?.getItem(savedKey) ?? "null") as Saved | null;
          if (found?.session === session) return found;
        } catch {
          noop();
        }
        return save({ session, seq: 0, on: random() < sampleRate });
      }

      function save(state: Saved) {
        try {
          store?.setItem(savedKey, JSON.stringify(state));
        } catch {
          noop();
        }
        return state;
      }

      function permitted() {
        return client.consent.status() === "granted" && !client.isOptedOut();
      }

      function sameSession({ session }: Person) {
        try {
          const stored = store?.getItem(sessionKey) ?? null;
          // Consent given after the first event leaves the session unsaved until the next one.
          if (stored === null) return !seen.has(session);
          if (stored.includes(session)) seen.add(session);
          return stored.includes(session);
        } catch {
          return false;
        }
      }

      function stop(recording: Recording | null) {
        if (!recording || recording.stopped) return;
        recording.stopped = true;
        recording.events = [];
        recording.stop();
        if (current === recording) current = null;
      }

      function refuse(recording: Recording) {
        save({ ...saved(recording.session), on: false });
        stop(recording);
      }

      async function deliver(recording: Recording, url: string, json: string, closing: boolean) {
        for (let tries = 1; tries <= maxTries; tries += 1) {
          if (!permitted()) return;
          const sent = await sendChunk(send, url, json, closing);
          if (sent === "stored") return;
          if (sent === "refused") break;
          await new Promise((resolve) => setTimeout(resolve, retryMs * tries));
        }
        refuse(recording);
      }

      function flush(recording: Recording, closing: boolean) {
        if (recording.stopped) return;
        if (!permitted() || !sameSession(recording)) {
          stop(recording);
          return;
        }
        const { events } = recording;
        const [first] = events;
        const last = events.at(-1);
        if (!first || !last) return;
        const state = saved(recording.session);
        if (state.seq === 0 && last.timestamp - first.timestamp < minDurationMs) return;
        if (state.seq > maxReplaySeq) {
          refuse(recording);
          return;
        }
        recording.events = [];
        recording.size = 0;
        save({ ...state, seq: state.seq + 1 });
        const endpoint = client.status().endpoint;
        const url = replayUrl({ endpoint, key, ...recording }, state.seq);
        const json = JSON.stringify(events);
        if (closing) void deliver(recording, url, json, true);
        else queue = queue.then(() => deliver(recording, url, json, false));
      }

      async function begin(who: Person) {
        const recording: Recording = { ...who, events: [], size: 0, stop: noop, stopped: false };
        current = recording;
        const load = options.load ?? (() => import("@rrweb/record"));
        const recorder = await load().catch(() => null);
        if (!recorder) console.warn("[spoar] replay needs the @rrweb/record package");
        // Consent or the session can end while the recorder loads.
        if (!recorder || recording.stopped || !permitted() || !sameSession(who)) {
          stop(recording);
          return;
        }
        const halt = recorder.record({
          emit: (event) => {
            if (recording.stopped) return;
            const clean = scrubEvent(event, { maskAllText });
            recording.events.push(clean);
            recording.size += JSON.stringify(clean).length;
            if (recording.size > maxChunkChars) flush(recording, false);
          },
          maskAllInputs: true,
          maskTextSelector: maskAllText ? "*" : maskTextSelector,
          maskTextFn: (text, element) =>
            maskAllText && element?.closest(unmasked) ? text : maskText(text),
          blockSelector: `video,${blockSelector}`,
          slimDOMOptions: "all",
          sampling: { mousemove: 100, scroll: 150, input: "last" },
          errorHandler: () => true,
        });
        const timer = setInterval(() => flush(recording, false), flushMs);
        recording.stop = () => {
          clearInterval(timer);
          halt?.();
        };
        if (recording.stopped) recording.stop();
      }

      function follow() {
        if (current && (!person || current.session !== person.session)) stop(current);
        if (current || !person || !permitted() || !saved(person.session).on) return;
        void begin(person);
      }

      const removers = [
        client.beforeSend((event) => {
          person = { session: event.session, visitor: event.visitor };
          // The session is saved only once its first event is allowed through.
          queueMicrotask(follow);
          return event;
        }),
        client.onConsent((status) => {
          if (status === "denied") person = null;
          follow();
        }),
        client.onHidden(() => {
          if (current) flush(current, true);
        }),
      ];
      return () => {
        if (current) flush(current, true);
        stop(current);
        for (const remove of removers) remove();
      };
    },
  });
}
