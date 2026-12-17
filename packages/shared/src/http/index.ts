export { isRecord } from "./json";
export { request } from "./request";
export type {
  Fetcher,
  HttpError,
  HttpErrorKind,
  HttpMethod,
  HttpOptions,
  HttpResponse,
  HttpResult,
  Json,
  JsonBody,
  JsonRecord,
  ParsedOptions,
  Parser,
  Query,
  QueryValue,
  RequestInput,
} from "./types";
export { trimSlash } from "./trim-slash";
export { withQuery } from "./url";
export { deleteJson, getJson, patchJson, postJson, putJson } from "./verbs";
