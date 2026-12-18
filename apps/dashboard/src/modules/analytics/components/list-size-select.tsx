"use client";

import { useRouter } from "next/navigation";

import { isOption } from "@/shared/options";
import { Select } from "@/shared/ui/select";

import { listSizes, viewQuery } from "../view-state";
import type { ControlProps } from "../view-state";

const isListSize = isOption(listSizes);

export function ListSizeSelect({ path, state }: ControlProps) {
  const router = useRouter();
  return (
    <div className="control-box">
      <Select
        variant="bare"
        label="Rows per list"
        value={String(state.items)}
        options={listSizes.map((size) => ({ value: String(size), label: `${size} items` }))}
        onChange={(value) => {
          const items = Number(value);
          if (isListSize(items)) {
            router.push(`${path}${viewQuery({ ...state, items })}`, { scroll: false });
          }
        }}
      />
    </div>
  );
}
