import { describe, expect, test } from "bun:test";

import { s3Bucket } from "../src/adapters/s3-bucket";
import { signS3 } from "../src/adapters/s3-sign";

describe("signS3", () => {
  test("matches the signature of AWS's example GET request", async () => {
    const headers = await signS3(
      {
        method: "GET",
        url: new URL("https://examplebucket.s3.amazonaws.com/test.txt"),
        headers: { range: "bytes=0-9" },
        body: new Uint8Array(new ArrayBuffer(0)),
        date: new Date("2013-05-24T00:00:00Z"),
      },
      {
        accessKeyId: "AKIAIOSFODNN7EXAMPLE",
        secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
        region: "us-east-1",
      },
    );

    expect(headers.authorization).toEndWith(
      "Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
    );
  });
});

describe("s3Bucket", () => {
  test("puts, reads and deletes objects, and answers null for a missing one", async () => {
    const objects = new Map<string, ArrayBuffer>();
    const bucket = s3Bucket({
      endpoint: "https://s3.example.test/",
      bucket: "replays",
      region: "auto",
      accessKeyId: "key",
      secretAccessKey: "secret",
      fetch: async (url, init) => {
        const { pathname } = new URL(url);
        if (init.method === "PUT") {
          objects.set(pathname, await new Response(init.body).arrayBuffer());
          return new Response(null, { status: 200 });
        }
        if (init.method === "DELETE") {
          objects.delete(pathname);
          return new Response(null, { status: 204 });
        }
        const found = objects.get(pathname);
        return new Response(found ?? null, { status: found ? 200 : 404 });
      },
    });

    await bucket.put("docs/s1/0", new Uint8Array([1, 2]));
    expect([...objects.keys()]).toEqual(["/replays/docs/s1/0"]);
    expect(await bucket.get("docs/s1/0")).toEqual({ ok: true, value: new Uint8Array([1, 2]) });
    await bucket.remove(["docs/s1/0"]);
    expect(await bucket.get("docs/s1/0")).toEqual({ ok: true, value: null });
  });
});
