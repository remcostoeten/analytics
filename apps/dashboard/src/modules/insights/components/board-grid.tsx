"use client";

import type { BoardItem, Insight, InsightQuery } from "@spoar/contract";
import type { ProjectID } from "@spoar/shared/semantic";

import { Button } from "@/shared/ui/button";

import { moveItem } from "../board";
import { InsightCard } from "./insight-card";

type Props = {
  project: ProjectID;
  items: BoardItem[];
  insights: Insight[];
  override: InsightQuery;
  onChange?: ((items: BoardItem[]) => void) | undefined;
};

function ItemActions({
  items,
  index,
  onChange,
}: {
  items: BoardItem[];
  index: number;
  onChange: (items: BoardItem[]) => void;
}) {
  const item = items[index];
  if (!item) return null;
  const width = item.width === "full" ? "half" : "full";

  return (
    <span className="flex flex-wrap gap-1">
      <Button
        variant="ghost"
        disabled={index === 0}
        onClick={() => onChange(moveItem(items, index, -1))}
      >
        Up
      </Button>
      <Button
        variant="ghost"
        disabled={index === items.length - 1}
        onClick={() => onChange(moveItem(items, index, 1))}
      >
        Down
      </Button>
      <Button
        variant="ghost"
        onClick={() =>
          onChange(items.map((entry, at) => (at === index ? { ...entry, width } : entry)))
        }
      >
        {item.width === "full" ? "Narrow" : "Widen"}
      </Button>
      <Button variant="ghost" onClick={() => onChange(items.filter((_, at) => at !== index))}>
        Remove
      </Button>
    </span>
  );
}

export function BoardGrid({ project, items, insights, override, onChange }: Props) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {items.map((item, index) => {
        const insight = insights.find((entry) => entry.id === item.insight);
        if (!insight) return null;
        return (
          <div key={item.insight} className={item.width === "full" ? "lg:col-span-2" : ""}>
            <InsightCard
              project={project}
              insight={insight}
              override={override}
              title={insight.name}
              problem={insight.problem}
              actions={
                onChange ? (
                  <ItemActions items={items} index={index} onChange={onChange} />
                ) : undefined
              }
            />
          </div>
        );
      })}
    </div>
  );
}
