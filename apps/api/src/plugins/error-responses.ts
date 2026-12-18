export const errorResponses = {
  400: "ApiError",
  401: "ApiError",
  403: "ApiError",
  404: "ApiError",
  409: "ApiError",
  500: "ApiError",
  503: "ApiError",
} as const;

export const readResponses = { ...errorResponses, 429: errorResponses[400] };

export const ingestErrors = {
  400: "ApiError",
  401: "ApiError",
  403: "ApiError",
  413: "ApiError",
  429: "ApiError",
  500: "ApiError",
  503: "ApiError",
} as const;
