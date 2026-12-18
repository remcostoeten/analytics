import { maxEventsPerBatch } from "@spoar/contract";
import type { IngestResult } from "@spoar/contract";
import { engineError } from "@spoar/engine";
import type { Credentials, Engine, EngineReply, IngestRequest } from "@spoar/engine";
import { err } from "@spoar/shared/result";

import { bearerToken } from "../../access/caller";
import type { IngestBody } from "./model";

/**
 * @name ingestCredentials
 * @description The ingest key of a request: the public key from `X-Project-Key` or the `key`
 * query parameter (which `sendBeacon` needs, as it cannot set headers), or the secret key from
 * `Authorization: Bearer`.
 *
 * @example
 * ingestCredentials(request); // { publicKey: "pk_live_...", secretKey: null }
 */
export function ingestCredentials(incoming: Request): Credentials {
  const { headers } = incoming;
  return {
    publicKey:
      headers.get("x-project-key") || new URL(incoming.url).searchParams.get("key") || null,
    secretKey: bearerToken(headers),
  };
}

/**
 * @name ingestEvents
 * @description The events service: limits a batch to 50 events, reads the public key from
 * `X-Project-Key` or the `key` query parameter (which `sendBeacon` needs, as it cannot set
 * headers) or the secret key from `Authorization: Bearer`, and hands the batch to the engine,
 * which checks each event and answers `{ accepted, duplicates, rejected }`. With `adminSession`,
 * the events and their visitor are stored as internal traffic.
 *
 * @example
 * const result = await ingestEvents(engine, body, request, new Date());
 */
export async function ingestEvents(
  engine: Engine,
  body: IngestBody,
  incoming: Request,
  receivedAt: Date,
  adminSession = false,
): EngineReply<IngestResult> {
  const { headers } = incoming;
  if (body.events.length > maxEventsPerBatch) {
    return err(
      engineError("PAYLOAD_TOO_LARGE", `A batch holds at most ${maxEventsPerBatch} events`),
    );
  }
  const request: IngestRequest = {
    credentials: ingestCredentials(incoming),
    receivedAt: receivedAt.toISOString(),
    sentAt: body.sentAt,
    request: { headers, adminSession },
    events: body.events,
  };
  return engine.ingest(request);
}
