import type { VitalRating } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";

import { ratingLabels } from "../speed";

type Props = { rating: Nullable<VitalRating> };

export function RatingBadge({ rating }: Props) {
  if (rating === null) return <span className="rating rating-none">Too few samples</span>;
  return <span className={`rating rating-${rating}`}>{ratingLabels[rating]}</span>;
}
