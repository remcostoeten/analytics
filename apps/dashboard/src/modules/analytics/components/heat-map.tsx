"use client";

import type { BreakdownRow } from "@spoar/contract";
import { useEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";

import { formatMetric } from "../format";
import type { CountMetric } from "../metrics";
import { countryCenter } from "../world-centers";
import world from "../world-shapes.json";
import { CountryCard, percent } from "./country-card";
import type { CountryStat } from "./country-card";
import { CountryLookup } from "./country-lookup";

type Props = {
  rows: BreakdownRow[];
  count: CountMetric;
  active?: string;
  onSelect?: (code: string) => void;
};

type Lit = {
  code: string;
  name: string;
  path: string;
  x: number;
  y: number;
  value: number;
  level: number;
  rank: number;
  share: number;
};

const levels = [1, 2, 3, 4, 5] as const;
const tipOffset = 14;
const hoverGrace = 90;
const maxPinned = 6;
const rippleCount = 3;
const countLabels = {
  visitors: "visitors",
  pageviews: "page views",
  sessions: "sessions",
} as const;

const pathByCode = new Map<string, string>();
const nameByCode = new Map<string, string>();

for (const shape of world.shapes) {
  pathByCode.set(shape.code, `${pathByCode.get(shape.code) ?? ""}${shape.path}`);
  if (!nameByCode.has(shape.code)) nameByCode.set(shape.code, shape.name);
}

const landPath = [...pathByCode.values()].join("");

function level(value: number, max: number) {
  return Math.max(1, Math.ceil(Math.sqrt(value / max) * levels.length));
}

export function HeatMap({ rows, count, active, onSelect }: Props) {
  const tooltip = useRef<HTMLDivElement>(null);
  const leaving = useRef<number>(0);
  const [code, setCode] = useState("");
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState("");
  const [pinned, setPinned] = useState<string[]>([]);

  useEffect(() => () => window.clearTimeout(leaving.current), []);

  const values = rows.flatMap((row) => {
    const value = row[count] ?? 0;
    return value > 0 ? [{ code: row.value, value }] : [];
  });
  const max = Math.max(1, ...values.map((entry) => entry.value));
  const total = Math.max(
    1,
    values.reduce((sum, entry) => sum + entry.value, 0),
  );
  const lit = values
    .flatMap(({ code: countryCode, value }): Lit[] => {
      const centre = countryCenter(countryCode);
      if (!centre) return [];
      return [
        {
          code: countryCode,
          name: centre.name,
          path: pathByCode.get(countryCode) ?? "",
          x: centre.x,
          y: centre.y,
          value,
          level: level(value, max),
          rank: 0,
          share: value / total,
        },
      ];
    })
    .toSorted((left, right) => right.value - left.value)
    .map((country, index) => ({ ...country, rank: index + 1 }))
    .toReversed();
  const top = lit.at(-1);
  const shown = lit.find((country) => country.code === code);
  const litByCode = new Map(lit.map((country) => [country.code, country]));
  const options = [...nameByCode].map(([optionCode, name]) => ({
    code: optionCode,
    name,
    value: litByCode.get(optionCode)?.value ?? 0,
  }));
  const stats = pinned.map((pinnedCode): CountryStat => {
    const country = litByCode.get(pinnedCode);
    return {
      code: pinnedCode,
      name: country?.name ?? nameByCode.get(pinnedCode) ?? pinnedCode,
      value: country?.value ?? 0,
      share: country?.share ?? 0,
      rank: country?.rank ?? null,
    };
  });
  const emptyPinned = pinned.filter((pinnedCode) => !litByCode.has(pinnedCode));

  function isHovered(entry: string) {
    return (open && entry === code) || entry === focus;
  }

  function isSelected(entry: string) {
    return entry === active || pinned.includes(entry);
  }

  function add(next: string) {
    setPinned((current) =>
      current.includes(next) ? current : [...current.slice(1 - maxPinned), next],
    );
  }

  function toggle(next: string) {
    setPinned((current) =>
      current.includes(next)
        ? current.filter((entry) => entry !== next)
        : [...current.slice(1 - maxPinned), next],
    );
  }

  function hideSoon() {
    if (leaving.current !== 0) return;
    leaving.current = window.setTimeout(() => {
      leaving.current = 0;
      setOpen(false);
    }, hoverGrace);
  }

  function cancelHide() {
    window.clearTimeout(leaving.current);
    leaving.current = 0;
  }

  function track(event: PointerEvent<HTMLElement>) {
    const target = event.target instanceof Element ? event.target.closest("[data-code]") : null;
    const next = target?.getAttribute("data-code") ?? "";
    if (next === "") {
      hideSoon();
      return;
    }
    cancelHide();
    setOpen(true);
    setCode(next);
    const tip = tooltip.current;
    if (!tip) return;
    tip.dataset.glide = String(tip.dataset.open === "true");
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    const flip = x + tipOffset + tip.offsetWidth > box.width;
    const left = flip ? x - tipOffset - tip.offsetWidth : x + tipOffset;
    const upper = Math.max(0, Math.min(y + tipOffset, box.height - tip.offsetHeight));
    tip.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(upper)}px, 0)`;
  }

  return (
    <figure className="heat-map" data-active={open} data-selectable>
      <CountryLookup options={options} pinned={pinned} onPick={add} onHover={setFocus} />
      <div
        className="heat-stage"
        onPointerMove={track}
        onPointerDown={track}
        onPointerLeave={hideSoon}
        onClick={(event) => {
          const target =
            event.target instanceof Element ? event.target.closest("[data-code]") : null;
          const picked = target?.getAttribute("data-code");
          if (picked) toggle(picked);
        }}
      >
        <svg
          viewBox={`0 0 ${world.width} ${world.height}`}
          role="img"
          aria-label="Map of visitors by country"
        >
          <path d={landPath} className="heat-land" />
          {emptyPinned.map((emptyCode) => (
            <path
              key={emptyCode}
              d={pathByCode.get(emptyCode) ?? ""}
              className="heat-empty"
              data-hovered={emptyCode === focus}
            />
          ))}
          {lit.map((country) => (
            <path
              key={country.code}
              d={country.path}
              data-code={country.code}
              data-hovered={isHovered(country.code)}
              data-selected={isSelected(country.code)}
              className={`heat-country heat-shape heat-level-${country.level}`}
            />
          ))}
          {lit.map((country) => (
            <g
              key={country.code}
              data-code={country.code}
              data-hovered={isHovered(country.code)}
              data-selected={isSelected(country.code)}
              className="heat-country"
            >
              <circle cx={country.x} cy={country.y} r={5} className="heat-hit" />
              {country.rank <= rippleCount ? (
                <circle cx={country.x} cy={country.y} r={4} className="heat-ripple" />
              ) : null}
              <circle cx={country.x} cy={country.y} r={2.4} className="heat-pin" />
            </g>
          ))}
        </svg>
        <div ref={tooltip} className="heat-tooltip" data-open={open} aria-hidden="true">
          {shown ? (
            <>
              <p className="heat-tooltip-name">{shown.name}</p>
              <p className="heat-tooltip-value">
                <span className="tabular-nums">{formatMetric(shown.value, "count")}</span>
                <span className="heat-tooltip-unit">{countLabels[count]}</span>
              </p>
              <p className="heat-tooltip-meta tabular-nums">
                {`${percent(shown.share)} of total, #${shown.rank} of ${lit.length}`}
              </p>
              <p className="heat-tooltip-meta">
                {pinned.includes(shown.code) ? "Click to unpin" : "Click to pin"}
              </p>
            </>
          ) : null}
        </div>
      </div>
      <ul className="sr-only">
        {lit.toReversed().map((country) => (
          <li key={country.code}>
            {`${country.name}: ${formatMetric(country.value, "count")} ${countLabels[count]}`}
          </li>
        ))}
      </ul>
      {stats.length > 0 ? (
        <ul className="country-cards">
          {stats.map((stat) => (
            <CountryCard
              key={stat.code}
              stat={stat}
              unit={countLabels[count]}
              total={total}
              filtered={stat.code === active}
              onFilter={onSelect ? () => onSelect(stat.code) : undefined}
              onClose={() => toggle(stat.code)}
              onHover={setFocus}
            />
          ))}
        </ul>
      ) : null}
      {top ? (
        <figcaption className="heat-scale">
          <span className="tabular-nums">1</span>
          <span className="heat-scale-steps" aria-hidden="true">
            {levels.map((step) => (
              <span key={step} className={`heat-level-${step}`} />
            ))}
          </span>
          <span className="tabular-nums">{formatMetric(max, "count")}</span>
          <span className="heat-scale-top">{`Most from ${top.name} (${percent(top.share)})`}</span>
        </figcaption>
      ) : null}
    </figure>
  );
}
