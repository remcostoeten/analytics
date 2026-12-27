export type S3Credentials = { accessKeyId: string; secretAccessKey: string; region: string };

export type Signable = {
  method: "GET" | "PUT" | "DELETE";
  url: URL;
  headers: { [name: string]: string };
  body: Uint8Array<ArrayBuffer>;
  date: Date;
};

const encoder = new TextEncoder();

function hex(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(data: Uint8Array<ArrayBuffer>) {
  return hex(await crypto.subtle.digest("SHA-256", data));
}

async function hmac(key: Uint8Array<ArrayBuffer>, text: string) {
  const imported = await crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", imported, encoder.encode(text)));
}

/**
 * @name signS3
 * @description The headers of an S3 request signed with AWS Signature Version 4: the given ones
 * with `host`, `x-amz-date`, `x-amz-content-sha256` and `authorization` added. The URL carries no
 * query string.
 *
 * @example
 * const headers = await signS3({ method: "GET", url, headers: {}, body: new Uint8Array(), date: new Date() }, credentials);
 */
export async function signS3(request: Signable, credentials: S3Credentials) {
  const { method, url, body, date } = request;
  const stamp = date.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const day = stamp.slice(0, 8);
  const payload = await sha256(body);
  const headers: { [name: string]: string } = {
    ...request.headers,
    host: url.host,
    "x-amz-content-sha256": payload,
    "x-amz-date": stamp,
  };
  const names = Object.keys(headers)
    .map((name) => name.toLowerCase())
    .sort();
  const lowered = new Map(
    Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]),
  );
  const canonical = [
    method,
    url.pathname,
    "",
    ...names.map((name) => `${name}:${lowered.get(name)?.trim()}`),
    "",
    names.join(";"),
    payload,
  ].join("\n");
  const scope = `${day}/${credentials.region}/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", stamp, scope, await sha256(encoder.encode(canonical))].join(
    "\n",
  );
  let key = encoder.encode(`AWS4${credentials.secretAccessKey}`);
  for (const part of [day, credentials.region, "s3", "aws4_request"]) key = await hmac(key, part);
  const signature = hex((await hmac(key, toSign)).buffer);
  return {
    ...headers,
    authorization: `AWS4-HMAC-SHA256 Credential=${credentials.accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`,
  };
}
