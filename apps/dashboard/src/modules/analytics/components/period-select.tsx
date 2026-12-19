"use client";

import { useRouter } from "next/navigation";

import { isOption } from "@/shared/options";
import { Select } from "@/shared/ui/select";

import { periods, viewQuery } from "../view-state";
import type { ControlProps, ViewState } from "../view-state";

type Props = ControlProps & { query?: (state: ViewState) => string };

const isPeriod = isOption(periods);

export function PeriodSelect({ path, state, query = viewQuery }: Props) {
  const router = useRouter();
  return (
    <div className="control-box">
      <Select
        variant="bare"
        label="Time range"
        value={state.range ? "custom" : state.period}
        options={
          state.range
            ? [
                {
                  value: "custom",
                  label:
                    state.range.from.slice(0, 16).replace("T", " ") +
                    " to " +
                    new Date(Date.parse(state.range.to) - 1)
                      .toISOString()
                      .slice(0, 16)
                      .replace("T", " "),
                },
                ...periods,
              ]
            : periods
        }
        onChange={(period) => {
          if (isPeriod(period))
            router.push(`${path}${query({ ...state, period, range: undefined })}`, {
              scroll: false,
            });
        }}
      />
      <span className="font-mono text-xs text-muted">UTC</span>
    </div>
  );
}
