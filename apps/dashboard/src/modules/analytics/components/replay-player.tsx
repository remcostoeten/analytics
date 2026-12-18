"use client";

import "@rrweb/replay/dist/style.css";

import type { Replayer } from "@rrweb/replay";
import type { eventWithTime, viewportResizeDimension } from "@rrweb/types";
import type { ProjectScope } from "@spoar/client";
import type { Replay } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";
import { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Ref } from "react";

import { failureMessage } from "@/shared/api/failure";
import { Button } from "@/shared/ui/button";
import { PauseIcon, PlayIcon } from "@/shared/ui/icons";

import { formatClock, loadRecording, offsetOf, recordingSpan, speeds } from "../replay";

export type PlayerHandle = { seek: (ts: string) => void };

type Size = viewportResizeDimension;

type Props = {
  scope: ProjectScope;
  replay: Replay["data"];
  canDelete: boolean;
  onDelete: () => Promise<void>;
  ref: Ref<PlayerHandle>;
};

const maxHeight = 520;

function isSize(value: unknown): value is Size {
  return (
    typeof value === "object" &&
    value !== null &&
    "width" in value &&
    "height" in value &&
    typeof value.width === "number" &&
    typeof value.height === "number"
  );
}

export function ReplayPlayer({ scope, replay, canDelete, onDelete, ref }: Props) {
  const section = useRef<HTMLElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const player = useRef<Nullable<Replayer>>(null);
  const wanted = useRef<Nullable<string>>(null);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "failed">("idle");
  const [problem, setProblem] = useState("");
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [span, setSpan] = useState({ start: 0, total: 0, first: 0 });
  const [speed, setSpeed] = useState<number>(1);
  const [skip, setSkip] = useState(true);
  const [size, setSize] = useState<Nullable<Size>>(null);
  const [width, setWidth] = useState(0);
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const jump = useCallback((offset: number, play: boolean) => {
    if (play) player.current?.play(offset);
    else player.current?.pause(offset);
    setPlaying(play);
    setAt(offset);
  }, []);

  async function load() {
    setState("loading");
    const [events, module] = await Promise.all([
      loadRecording((seq) => scope.replayEvents(replay.session, seq), replay.seqs),
      import("@rrweb/replay").catch(() => null),
    ]);
    if (!stage.current) return;
    if (!events.ok || !module || events.value.length < 2) {
      setProblem(
        events.ok
          ? "This recording has nothing to play."
          : failureMessage(events.error, "load the recording"),
      );
      setState("failed");
      return;
    }
    // The recorder writes rrweb events and the API stores them unread, so this is their type.
    const replayer = new module.Replayer(events.value as eventWithTime[], {
      root: stage.current,
      skipInactive: true,
      mouseTail: false,
      showWarning: false,
    });
    replayer.on("resize", (next) => {
      if (isSize(next)) setSize(next);
    });
    replayer.on("finish", () => setPlaying(false));
    player.current = replayer;
    const found = recordingSpan(events.value, replayer.getMetaData().totalTime);
    setSpan(found);
    setState("ready");
    jump(wanted.current ? offsetOf(wanted.current, found) : found.first, true);
  }

  useImperativeHandle(ref, () => ({
    seek: (ts) => {
      section.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      wanted.current = ts;
      if (state === "ready") jump(offsetOf(ts, span), playing);
      else if (state !== "loading") void load();
    },
  }));

  useEffect(() => () => player.current?.destroy(), []);

  useEffect(() => {
    if (!frame.current) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!playing) return;
    let tick = requestAnimationFrame(function update() {
      setAt(Math.min(player.current?.getCurrentTime() ?? 0, span.total));
      tick = requestAnimationFrame(update);
    });
    return () => cancelAnimationFrame(tick);
  }, [playing, span.total]);

  useEffect(() => {
    if (!asking || deleting) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setAsking(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [asking, deleting]);

  const scale = size ? Math.min(width / size.width, maxHeight / size.height, 1) : 1;

  return (
    <section ref={section} className="panel-section grid grid-cols-1 gap-3">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid gap-1">
          <h2 className="text-base font-semibold">Recording</h2>
          <p className="text-sm text-muted">What the visitor saw. Form values are masked.</p>
        </div>
        {canDelete ? (
          <Button
            variant={asking ? "ghost" : "danger"}
            disabled={deleting}
            aria-expanded={asking}
            onClick={() => setAsking(!asking)}
          >
            {asking ? "Keep" : "Delete"}
          </Button>
        ) : null}
      </header>
      {asking ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p role="alert" className="text-sm">
            Delete this recording for good? The visit and its events stay.
          </p>
          <Button
            variant="danger"
            disabled={deleting}
            onClick={async () => {
              setDeleting(true);
              await onDelete();
              setDeleting(false);
            }}
          >
            {deleting ? "Deleting" : "Delete recording"}
          </Button>
        </div>
      ) : null}
      <div ref={frame} className="replay-frame" data-state={state}>
        {state === "ready" ? null : (
          <div className="grid min-h-60 place-items-center p-6 text-center">
            {state === "failed" ? (
              <p className="text-sm text-err">{problem}</p>
            ) : (
              <Button disabled={state === "loading"} onClick={() => void load()}>
                {state === "loading" ? "Loading" : "Play recording"}
              </Button>
            )}
          </div>
        )}
        <div
          className="mx-auto overflow-hidden"
          style={size ? { width: size.width * scale, height: size.height * scale } : undefined}
        >
          <div
            ref={stage}
            className="origin-top-left"
            style={size ? { width: size.width, transform: `scale(${scale})` } : undefined}
          />
        </div>
      </div>
      {state === "ready" ? (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="ghost-button"
            aria-label={playing ? "Pause" : "Play"}
            onClick={() => jump(!playing && at >= span.total ? span.first : at, !playing)}
          >
            {playing ? <PauseIcon className="size-4" /> : <PlayIcon className="size-4" />}
          </button>
          <span className="font-mono text-xs tabular-nums">
            {formatClock(at)} / {formatClock(span.total)}
          </span>
          <input
            type="range"
            className="min-w-40 flex-1 accent-accent"
            aria-label="Position"
            aria-valuetext={`${formatClock(at)} of ${formatClock(span.total)}`}
            min={span.first}
            max={span.total}
            step={100}
            value={at}
            onChange={(event) => jump(Number(event.target.value), playing)}
          />
          <div role="group" aria-label="Speed" className="segmented">
            {speeds.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={value === speed}
                className="segment"
                onClick={() => {
                  player.current?.setConfig({ speed: value });
                  setSpeed(value);
                }}
              >
                {value}x
              </button>
            ))}
          </div>
          <div className="segmented">
            <button
              type="button"
              aria-pressed={skip}
              className="segment"
              onClick={() => {
                player.current?.setConfig({ skipInactive: !skip });
                setSkip(!skip);
              }}
            >
              Skip pauses
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
