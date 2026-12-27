import type {
  builtInDimensions,
  builtInMetrics,
  ErrorCode,
  ErrorDetails,
  ExportFormat,
  FilterQuery,
  PageQuery,
  RangeQuery,
} from "@spoar/contract";
import type { Fetcher, HttpMethod, JsonBody, Query } from "@spoar/shared/http";
import type { Result } from "@spoar/shared/result";
import type { Milliseconds, Nullable, ProjectID, Timestamp } from "@spoar/shared/semantic";

export type BuiltInMetric = (typeof builtInMetrics)[number];

export type PropMetric = `sum:prop.${string}` | `avg:prop.${string}`;

export type Metric = BuiltInMetric | PropMetric;

export type BuiltInDimension = (typeof builtInDimensions)[number];

export type CustomDimension = `prop:${string}` | `trait:${string}` | `group:${string}`;

export type Dimension = BuiltInDimension | CustomDimension;

export type Filters = { [Name in Dimension]?: string };

export type DateInput = Date | Timestamp;

export type ReadOptions = RangeQuery &
  Omit<FilterQuery, "filter"> & { filter?: Filters; segment?: string };

export type ScopeState = Omit<ReadOptions, "filter"> & {
  project: Nullable<ProjectID>;
  filter: Filters;
};

export type Page = PageQuery;

export type DownloadFormat = Exclude<ExportFormat, "json">;

export type Download = { format: DownloadFormat };

export type ClientErrorCode =
  | ErrorCode
  | "NO_TOKEN"
  | "NETWORK"
  | "TIMEOUT"
  | "ABORTED"
  | "BAD_URL"
  | "BAD_RESPONSE";

export type ClientError = {
  code: ClientErrorCode;
  message: string;
  status: Nullable<number>;
  details: Nullable<ErrorDetails>;
  requestId: Nullable<string>;
};

export type ClientResult<Value> = Promise<Result<Value, ClientError>>;

export type Credentials = "include" | "same-origin" | "omit";

export type ClientOptions<Projects extends ProjectID = ProjectID> = {
  endpoint: string;
  token?: string;
  credentials?: Credentials;
  projects?: readonly Projects[];
  fetch?: Fetcher;
  timeoutMs?: Milliseconds;
};

export type Call = {
  method: HttpMethod;
  path: string;
  query?: Query;
  body?: JsonBody;
  signal?: AbortSignal;
  timeoutMs?: Milliseconds;
};

export type Send = {
  json: <Body>(call: Call) => ClientResult<Body>;
  data: <Value>(call: Call) => ClientResult<Value>;
  remove: (path: string) => ClientResult<null>;
  text: (call: Call) => ClientResult<string>;
  bytes: (call: Call) => ClientResult<ArrayBuffer>;
};
