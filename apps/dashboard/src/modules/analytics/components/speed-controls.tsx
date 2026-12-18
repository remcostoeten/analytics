"use client";

import { percentiles } from "@spoar/contract/values";

import { Link } from "@/shared/ui/link";
import { Tabs } from "@/shared/ui/tabs";
import { useRouter } from "next/navigation";

import { Select } from "@/shared/ui/select";

import { speedDevice, speedDevices } from "../speed";
import { viewQuery, withFilter } from "../view-state";
import type { ControlProps } from "../view-state";

export function PercentileSelect({ path, state }: ControlProps) {
  const router = useRouter();
  return (
    <div className="control-box">
      <Select
        variant="bare"
        label="Percentile"
        value={String(state.percentile)}
        options={percentiles.map((percentile) => ({
          value: String(percentile),
          label: `p${percentile}`,
        }))}
        onChange={(value) => {
          const percentile = percentiles.find((entry) => String(entry) === value);
          if (percentile) router.push(`${path}${viewQuery({ ...state, percentile })}`);
        }}
      />
    </div>
  );
}

export function DeviceTabs({ path, state }: ControlProps) {
  const current = speedDevice(state.filters);
  return (
    <Tabs label="Device">
      {speedDevices.map((device) => (
        <Link
          key={device.value}
          href={`${path}${viewQuery(withFilter(state, "device", device.value === "all" ? null : device.value))}`}
          aria-current={current === device.value ? "page" : undefined}
          className="tab"
          scroll={false}
        >
          {device.label}
        </Link>
      ))}
    </Tabs>
  );
}
