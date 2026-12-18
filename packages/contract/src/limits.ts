export const maxEventsPerBatch = 50;
export const maxBodyBytes = 60 * 1024;
export const maxReportBytes = 16 * 1024;
export const maxReportsPerBatch = 20;
export const maxGroups = 5;
export const maxGroupId = 128;
export const maxReleaseLength = 2048;
// A group type: a lowercase letter, then up to 31 lowercase letters, digits or underscores.
export const groupTypePattern = "^[a-z][a-z0-9_]{0,31}$";
export const maxProjectIdLength = 64;
// A project id: a lowercase letter or digit, then lowercase letters, digits, dots and dashes.
export const projectIdPattern = "^[a-z0-9][a-z0-9.-]*$";
export const maxReplayChunkBytes = 1024 * 1024;
export const maxReplaySeq = 999;
export const maxProps = 25;
export const maxPropKeyLength = 255;
export const maxPropValueLength = 255;
export const maxLongPropValueLength = 2048;
export const longPropKeys = ["stack", "breadcrumbs"] as const;
export const maxEventNameLength = 64;
export const maxTextLength = 2048;
