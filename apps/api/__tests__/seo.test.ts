import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { PGlite } from "@electric-sql/pglite";
import {
  SearchConnection,
  SearchConsole,
  SearchConsoleSignIn,
  SearchIndex,
  SeoAudit,
} from "@spoar/contract";
import type { SeoCheck } from "@spoar/contract";
import { createEngine } from "@spoar/engine";
import { fixedClock, memoryLogger } from "@spoar/engine/adapters/memory";
import { pgliteAccess, pgliteAdapters } from "@spoar/engine/adapters/pglite";
import { webCryptoHasher } from "@spoar/engine/adapters/system";
import { runMigrations } from "@spoar/engine/db/migrate";
import { migrationsDirectory, readMigrations } from "@spoar/engine/db/migration-files";
import type { Static, TSchema } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";

import { createApp } from "../src/app";
import { openGeo } from "../src/geo";
import { googleToken, readGoogleCredentials } from "../src/modules/seo/google-token";
import { googleConnection } from "../src/modules/seo/google-connection";
import type {
  GoogleClient,
  GoogleConnection,
  GoogleSource,
} from "../src/modules/seo/google-connection";
import { createSealer } from "../src/modules/seo/seal";
import { pickProperty } from "../src/modules/seo/google-search";
import { parentHosts, siteHost } from "../src/modules/seo/host";
import { parseHtml, parseSitemap } from "../src/modules/seo/parse-html";
import { parseRobots } from "../src/modules/seo/robots";
import { siteFetcher } from "../src/modules/seo/site-fetcher";

type Answer = Response | null;

type Handler = (url: URL, init: RequestInit) => Answer | Promise<Answer>;

const now = new Date("2026-12-12T09:00:00.000Z");
const clock = fixedClock(now);
const database = new PGlite();
const hasher = webCryptoHasher();
const geo = openGeo([], []);
const stores = pgliteAccess(database);
const adapters = pgliteAdapters(database, clock);
const admin = { authorization: "Bearer at_test_admin" };
const reader = { authorization: "Bearer at_test_reader" };

const calls: string[] = [];
let handler: Handler = () => null;

async function send(url: string, init: RequestInit) {
  calls.push(url);
  const answer = await handler(new URL(url), init);
  if (!answer) throw new TypeError(`nothing answers at ${url}`);
  return answer;
}

const secret = "s".repeat(48);
const dashboard = "https://dash.test";
const returnTo = `${dashboard}/dashboard/projects/shop/seo/search`;

function connection(client: GoogleClient | null, at = () => clock.now()) {
  return googleConnection({
    credentials: null,
    client,
    store: stores.google,
    secret,
    callbackUrl: "http://localhost/v2/search-console/callback",
    origins: [dashboard],
    send,
    clock: at,
  });
}

function fixedSource(source: GoogleSource): GoogleConnection {
  return { ...connection(null), source: async () => ({ ok: true, value: source }) };
}

async function sessions(headers: Headers) {
  const userId = headers.get("cookie")?.replace("test=", "");
  return userId
    ? { userId, name: userId, login: userId, image: null, expiresAt: new Date("2027-01-01") }
    : null;
}

function app(google: GoogleConnection) {
  return createApp({
    engine: (logger) =>
      createEngine(
        { ...adapters, geo: geo.lookup, hasher, clock, logger },
        { stages: [], signals: [], enrichers: [], dimensions: [] },
        { ipSecret: "x".repeat(48), rateLimit: { limit: 1000, windowSeconds: 60 } },
      ),
    logger: () => memoryLogger(),
    clock: () => clock.now(),
    dashboardOrigin: null,
    docsBase: "https://api.example.test/v2/openapi",
    geo: { city: geo.city, asn: geo.asn, loadMs: geo.loadMs },
    access: {
      ...stores,
      sessions,
      hasher,
      clock: () => clock.now(),
      cronSecret: null,
    },
    reads: {
      store: stores.reads,
      details: stores.details,
      feed: stores.feed,
      speed: stores.speed,
      issues: stores.issues,
      live: { waitMs: 50, streamMs: 200 },
      limiter: adapters.limiter,
      hasher,
      ipSecret: "x".repeat(48),
      publicLimit: 1000,
      clock: () => clock.now(),
    },
    query: {
      runner: stores.queries,
      log: stores.queryLog,
      saved: stores.savedQueries,
      limiter: adapters.limiter,
      perMinute: 30,
    },
    annotations: stores.annotations,
    authHandler: null,
    seo: { send, clock: () => clock.now(), google },
  });
}

const bare = app(connection(null));
const connected = app(
  fixedSource({
    token: async () => ({ ok: true, value: "ya29.test" }),
    send,
    account: "spoar@test.iam.gserviceaccount.com",
  }),
);

async function read<Schema extends TSchema>(
  schema: Schema,
  path: string,
  api = bare,
): Promise<Static<Schema>> {
  const response = await api.handle(
    new Request(`http://localhost/v2/projects/${path}`, { headers: admin }),
  );
  const json: unknown = await response.json();
  if (!Value.Check(schema, json)) {
    throw new Error(`${response.status} does not match: ${JSON.stringify(json).slice(0, 400)}`);
  }
  return json;
}

function html(body: string, headers: { [name: string]: string } = {}) {
  return new Response(body, {
    headers: { "content-type": "text/html; charset=utf-8", ...headers },
  });
}

function bodyOf(init: RequestInit) {
  return new Response(init.body).text();
}

function redirect(location: string) {
  return new Response(null, { status: 308, headers: { location } });
}

function statusOf(checks: SeoCheck[], id: string) {
  return checks.find((check) => check.id === id)?.status;
}

const words = Array.from({ length: 60 }, (_, index) => `word${index}`).join(" ");
const goodPage = `<!doctype html><html lang="en"><head>
  <title>A site about testing things</title>
  <meta name="description" content="This page exists so the site check has something complete to look at.">
  <meta name="viewport" content="width=device-width">
  <meta name="google-site-verification" content="abc">
  <meta property="og:title" content="t"><meta property="og:description" content="d"><meta property="og:image" content="/i.png">
  <link rel="canonical" href="https://shop.test/"><link rel="icon" href="/icon.png">
  <script type="application/ld+json">{"@graph":[{"@type":"WebSite"}]}</script>
  </head><body><h1>Testing</h1><h2>More</h2><p>${words}</p><img src="/a.png" alt="" width="1" height="1"></body></html>`;

function shop(url: URL): Response | null {
  if (url.hostname === "cloudflare-dns.com") {
    return Response.json({ Answer: [{ data: '"google-site-verification=xyz"' }] });
  }
  if (url.hostname === "www.shop.test") return redirect("https://shop.test/");
  if (url.hostname !== "shop.test") return null;
  if (url.protocol === "http:") return redirect("https://shop.test/");
  if (url.pathname === "/") {
    return html(goodPage, { "strict-transport-security": "max-age=1" });
  }
  if (url.pathname === "/robots.txt") {
    return new Response(
      "User-agent: *\nDisallow: /private\nSitemap: https://shop.test/sitemap.xml",
    );
  }
  if (url.pathname === "/sitemap.xml") {
    return new Response(
      "<urlset><url><loc>https://shop.test/</loc></url><url><loc>https://shop.test/hidden</loc></url></urlset>",
    );
  }
  if (url.pathname === "/hidden") {
    return html(
      '<title>x</title><meta name="robots" content="noindex"><link rel="canonical" href="https://shop.testhttps//shop.test/hidden"><body>short</body>',
    );
  }
  if (url.pathname === "/pricing") return html(goodPage.replace("https://shop.test/", "/pricing"));
  return new Response("gone", { status: 404, headers: { "content-type": "text/html" } });
}

beforeAll(async () => {
  const report = await runMigrations(
    {
      execute: async (statement) => {
        await database.exec(statement);
      },
      applied: async () => [],
      record: async () => {},
    },
    readMigrations(migrationsDirectory),
    { dryRun: false, baseline: null },
  );
  if (!report.ok) throw new Error(report.error.message);
  await database.query(
    `INSERT INTO projects (id, name, domain, public_key, secret_key_hash, allowed_origins, visibility) VALUES
      ('shop', 'shop', 'shop.test', 'pk_test_shop', 'x', '{}', 'public'),
      ('local', 'local', 'localhost:3000', 'pk_test_local', 'y', '{}', 'private')`,
  );
  await database.query(
    "INSERT INTO api_tokens (id, name, token_hash, scope, project_ids) VALUES ('tok_admin', 'admin', $1, 'admin', NULL), ('tok_reader', 'reader', $2, 'read', NULL)",
    [await hasher.sha256("at_test_admin"), await hasher.sha256("at_test_reader")],
  );
  await database.query(
    `INSERT INTO events (project_id, type, name, ts, path, visitor_id, session_id, bot_score, bot_reasons, fingerprint)
     SELECT 'shop', 'pageview', 'pageview', '2026-12-11T10:00:00Z', p.path, 'v' || n, 's' || n, 0, '{}', p.path || n
     FROM (VALUES ('/pricing', 3), ('/old', 2), ('/private/a', 1)) AS p(path, visitors), generate_series(1, p.visitors) AS n`,
  );
});

beforeEach(() => {
  calls.length = 0;
  handler = shop;
});

async function tool(name: string, args = {}, api = bare) {
  const response = await api.handle(
    new Request("http://localhost/v2/mcp", {
      method: "POST",
      headers: { ...admin, "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: { project: "shop", ...args } },
      }),
    }),
  );
  const { result } = await response.json();
  return result;
}

describe("access", () => {
  test("needs a project admin, also on a public project", async () => {
    for (const path of ["seo", "search-console", "search-console/index"]) {
      const url = `http://localhost/v2/projects/shop/${path}`;
      expect((await bare.handle(new Request(url))).status).toBe(401);
      expect((await bare.handle(new Request(url, { headers: reader }))).status).toBe(403);
    }
    expect(calls).toEqual([]);
  });

  test("never requests a domain that is not public", async () => {
    const response = await bare.handle(
      new Request("http://localhost/v2/projects/local/seo", { headers: admin }),
    );
    expect(response.status).toBe(400);
    expect(calls).toEqual([]);
  });
});

describe("the site check", () => {
  test("checks the site, the visited pages and the sitemap", async () => {
    const { data } = await read(SeoAudit, "shop/seo");
    expect(data.origin).toBe("https://shop.test");
    expect(data.sitemap).toEqual({
      url: "https://shop.test/sitemap.xml",
      urls: { count: 2, complete: true },
    });
    expect(data.pages.map((page) => [page.path, page.visitors, page.inSitemap])).toEqual([
      ["/", null, true],
      ["/pricing", 3, false],
      ["/old", 2, false],
      ["/private/a", 1, false],
      ["/hidden", null, true],
    ]);
    expect(data.verification[0]).toEqual({ engine: "google", found: ["meta", "dns"] });
    for (const id of ["home", "robots-txt", "sitemap", "not-found", "one-host", "http-redirect"]) {
      expect([id, statusOf(data.site, id)]).toEqual([id, "pass"]);
    }
    expect(statusOf(data.site, "sitemap-coverage")).toBe("warn");
    expect(statusOf(data.site, "duplicate-title")).toBe("warn");
    expect(statusOf(data.site, "nosniff")).toBe("warn");
    const total = data.summary.pass + data.summary.warn + data.summary.fail;
    expect(total).toBe(data.site.length + data.pages.flatMap((page) => page.checks).length);
  });

  test("passes a complete page and names what is wrong on others", async () => {
    const { data } = await read(SeoAudit, "shop/seo");
    const [home, pricing, old, , hidden] = data.pages;
    expect(home?.checks.filter((check) => check.status !== "pass")).toEqual([]);
    expect(home?.structuredData).toEqual(["WebSite"]);
    expect(pricing?.indexable).toBe(true);
    expect(old?.checks.map((check) => [check.id, check.status])).toEqual([["status", "warn"]]);
    expect(hidden?.indexable).toBe(false);
    expect(statusOf(hidden?.checks ?? [], "indexing")).toBe("fail");
    expect(statusOf(hidden?.checks ?? [], "viewport")).toBe("fail");
    expect(statusOf(hidden?.checks ?? [], "canonical")).toBe("fail");
  });

  test("answers one failed check when the home page is down or lives elsewhere", async () => {
    handler = () => null;
    const down = await read(SeoAudit, "shop/seo");
    expect(down.data.site.map((check) => [check.id, check.status])).toEqual([["home", "fail"]]);
    expect(down.data.pages).toEqual([]);
    handler = () => redirect("https://elsewhere.test/");
    const moved = await read(SeoAudit, "shop/seo");
    expect(moved.data.site[0]?.found).toBe("Redirects to https://elsewhere.test/");
    expect(calls.some((url) => url.includes("elsewhere"))).toBe(false);
  });
});

describe("the seo_check tool", () => {
  test("groups what did not pass, failures first, and leaves the passed checks out", async () => {
    const { data } = await read(SeoAudit, "shop/seo");
    const { structuredContent: report } = await tool("seo_check");
    expect(report.summary).toEqual(data.summary);
    const statuses = report.problems.map((problem: SeoCheck) => problem.status);
    expect(statuses).toEqual(statuses.toSorted());
    expect(new Set(statuses)).toEqual(new Set(["fail", "warn"]));
    const places = report.problems.flatMap((problem: { places: object[] }) => problem.places);
    expect(places).toHaveLength(data.summary.warn + data.summary.fail);
    const viewport = report.problems.find((problem: SeoCheck) => problem.id === "viewport");
    expect(viewport).toMatchObject({ status: "fail", places: [{ path: "/hidden" }] });
    const nosniff = report.problems.find((problem: SeoCheck) => problem.id === "nosniff");
    expect(nosniff.places[0].path).toBeNull();
    expect(report.pages).toHaveLength(data.pages.length);
    expect(report.pages[0]).not.toHaveProperty("checks");
  });

  test("passes the route's error on", async () => {
    const result = await tool("seo_check", { project: "local" });
    expect(result.isError).toBe(true);
  });
});

describe("Search Console", () => {
  const row = { clicks: 4, impressions: 50, ctr: 0.08, position: 7.26 };

  const keys: { [dimension: string]: string } = {
    query: "buy things",
    page: "https://shop.test/",
    country: "nld",
    device: "MOBILE",
  };

  async function google(url: URL, init: RequestInit): Promise<Answer> {
    if (url.hostname !== "searchconsole.googleapis.com") return shop(url);
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer ya29.test");
    if (url.pathname === "/webmasters/v3/sites") {
      return Response.json({
        siteEntry: [
          { siteUrl: "https://shop.test/", permissionLevel: "siteUnverifiedUser" },
          { siteUrl: "sc-domain:shop.test", permissionLevel: "siteFullUser" },
        ],
      });
    }
    if (url.pathname.endsWith("/sitemaps")) {
      return Response.json({
        sitemap: [
          {
            path: "https://shop.test/sitemap.xml",
            lastDownloaded: "2026-12-10T03:00:00.000Z",
            errors: "1",
            contents: [{ type: "web", submitted: "12" }],
          },
          { path: "https://blog.shop.test/sitemap.xml" },
        ],
      });
    }
    if (url.pathname.endsWith("/searchAnalytics/query")) {
      const body = JSON.parse(await bodyOf(init));
      expect(body.dimensionFilterGroups[0].filters[0].expression).toBe(
        "^https?://(www\\.)?shop\\.test/",
      );
      const [dimension] = body.dimensions;
      if (!dimension) return Response.json({ rows: [row] });
      return Response.json({
        rows: [{ ...row, keys: [keys[dimension] ?? body.endDate] }],
      });
    }
    const { inspectionUrl } = JSON.parse(await bodyOf(init));
    if (inspectionUrl.endsWith("/old")) {
      return Response.json({ error: { message: "Quota exceeded" } }, { status: 429 });
    }
    return Response.json({
      inspectionResult: {
        indexStatusResult: {
          verdict: inspectionUrl === "https://shop.test/" ? "PASS" : "NEUTRAL",
          coverageState: "Submitted and indexed",
          lastCrawlTime: "2026-12-10T21:04:00Z",
        },
      },
    });
  }

  test("says when the API has no credentials", async () => {
    const { data } = await read(SearchConsole, "shop/search-console");
    expect(data).toMatchObject({ state: "not-configured", account: null, totals: null });
    expect((await read(SearchIndex, "shop/search-console/index")).data.pages).toEqual([]);
    expect(calls).toEqual([]);
  });

  test("names the account to add when no property covers the domain", async () => {
    handler = () => Response.json({});
    const { data } = await read(SearchConsole, "shop/search-console", connected);
    expect(data).toMatchObject({
      state: "no-property",
      account: "spoar@test.iam.gserviceaccount.com",
      property: null,
    });
  });

  test("reads the period that ends three days ago, next to the one before", async () => {
    handler = google;
    const { data } = await read(SearchConsole, "shop/search-console?period=7d", connected);
    expect(data.range).toEqual({ from: "2026-12-03", to: "2026-12-09" });
    expect(data.totals).toEqual({ clicks: 4, impressions: 50, ctr: 0.08, position: 7.3 });
    expect(data.previous).not.toBeNull();
    expect(data.days).toHaveLength(7);
    expect(data.days.at(-1)).toMatchObject({ day: "2026-12-09", clicks: 4 });
    expect(data.days[0]?.clicks).toBe(0);
    expect(data.queries.map((entry) => entry.value)).toEqual(["buy things"]);
    expect(data.countries.map((entry) => entry.value)).toEqual(["NL"]);
    expect(data.devices.map((entry) => entry.value)).toEqual(["mobile"]);
    expect(data.sitemaps).toEqual([
      {
        url: "https://shop.test/sitemap.xml",
        submittedAt: null,
        readAt: "2026-12-10T03:00:00.000Z",
        pending: false,
        errors: 1,
        warnings: 0,
        urls: 12,
      },
    ]);
  });

  test("inspects the home page and visited pages, keeping a failed one as a row", async () => {
    handler = google;
    const { data } = await read(SearchIndex, "shop/search-console/index", connected);
    expect(data.pages.map((page) => [page.path, page.verdict])).toEqual([
      ["/", "indexed"],
      ["/pricing", "not-indexed"],
      ["/old", "unknown"],
      ["/private/a", "not-indexed"],
    ]);
    expect(data.pages[2]?.error).toContain("Quota exceeded");
  });

  test("reads the numbers and the index status over MCP", async () => {
    handler = google;
    const numbers = await tool("search_console", { period: "7d" }, connected);
    expect(numbers.structuredContent).toMatchObject({
      state: "connected",
      range: { from: "2026-12-03", to: "2026-12-09" },
      totals: { clicks: 4 },
    });
    expect(numbers.structuredContent).not.toHaveProperty("note");
    const index = await tool("search_index", {}, connected);
    expect(index.structuredContent.pages[0]).toMatchObject({ path: "/", verdict: "indexed" });
  });

  test("tells an MCP client how to get Search Console connected", async () => {
    for (const name of ["search_console", "search_index"]) {
      const { structuredContent } = await tool(name);
      expect(structuredContent.state).toBe("not-configured");
      expect(structuredContent.note).toContain("owner connects a Google account");
    }
  });

  test("passes Google's own message on when a call fails", async () => {
    handler = () => Response.json({ error: { message: "API not enabled" } }, { status: 403 });
    const response = await connected.handle(
      new Request("http://localhost/v2/projects/shop/search-console", { headers: admin }),
    );
    expect(response.status).toBe(503);
    expect(await response.text()).toContain("API not enabled");
  });
});

describe("connecting a Google account", () => {
  const client = { id: "client-id", secret: "client-secret" };
  const api = app(connection(client));
  const later = connection(client, () => new Date(now.getTime() + 11 * 60_000));
  const scope = "https://www.googleapis.com/auth/webmasters.readonly";
  const forms: URLSearchParams[] = [];
  let granted = scope;

  async function google(url: URL, init: RequestInit): Promise<Answer> {
    if (url.hostname === "oauth2.googleapis.com") {
      const form = new URLSearchParams(await bodyOf(init));
      forms.push(form);
      if (url.pathname === "/revoke") return new Response(null);
      return form.get("grant_type") === "authorization_code"
        ? Response.json({ refresh_token: "1//refresh", scope: granted })
        : Response.json({ access_token: "ya29.account", expires_in: 3599 });
    }
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer ya29.account");
    return Response.json({});
  }

  function call(method: string, path: string, user: string | null, body?: { returnTo: string }) {
    const headers = new Headers({ "content-type": "application/json" });
    if (user) headers.set("cookie", `test=${user}`);
    return api.handle(
      new Request(`http://localhost/v2/search-console${path}`, {
        method,
        headers,
        body: body && JSON.stringify(body),
      }),
    );
  }

  async function status() {
    return Value.Parse(SearchConnection, await (await call("GET", "", "own")).json()).data;
  }

  async function consent() {
    const response = await call("POST", "/connect", "own", { returnTo });
    return new URL(Value.Parse(SearchConsoleSignIn, await response.json()).data.url);
  }

  function callback(consented: URL, user: string | null, answer = "code=4/abc") {
    const state = encodeURIComponent(consented.searchParams.get("state") ?? "");
    return call("GET", `/callback?${answer}&state=${state}`, user);
  }

  beforeAll(async () => {
    await database.exec(`
      INSERT INTO auth_user (id, name, email, github_login) VALUES
        ('own', 'own', 'own@example.test', 'own'), ('adm', 'adm', 'adm@example.test', 'adm');
      INSERT INTO auth_organization (id, name, slug) VALUES ('org_main', 'main', 'main');
      INSERT INTO auth_member (id, organization_id, user_id, role) VALUES
        ('mem_own', 'org_main', 'own', 'owner'), ('mem_adm', 'org_main', 'adm', 'admin');
    `);
  });

  beforeEach(async () => {
    await database.exec("DELETE FROM google_connections");
    forms.length = 0;
    granted = scope;
    handler = google;
  });

  test("is for the signed-in owner", async () => {
    for (const [method, path] of [
      ["GET", ""],
      ["POST", "/connect"],
      ["DELETE", ""],
    ] as const) {
      const body = method === "POST" ? { returnTo } : undefined;
      expect((await call(method, path, null, body)).status).toBe(401);
      expect((await call(method, path, "adm", body)).status).toBe(403);
    }
    const token = new Request("http://localhost/v2/search-console", { headers: admin });
    expect((await api.handle(token)).status).toBe(403);
  });

  test("connects, reads with the account and disconnects", async () => {
    expect(await status()).toEqual({ source: null, connectedAt: null, canConnect: true });
    const url = await consent();
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("scope")).toBe(scope);
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.href).not.toContain("client-secret");

    const done = await callback(url, "own");
    expect(done.status).toBe(302);
    expect(done.headers.get("location")).toBe(`${returnTo}?google=connected`);
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(forms[0]?.get("code_verifier") ?? ""),
    );
    expect(Buffer.from(digest).toString("base64url")).toBe(
      url.searchParams.get("code_challenge") ?? "",
    );
    expect(await status()).toEqual({
      source: "account",
      connectedAt: now.toISOString(),
      canConnect: true,
    });
    const stored = await database.query("SELECT * FROM google_connections");
    expect(JSON.stringify(stored.rows)).not.toContain("1//refresh");

    const { data } = await read(SearchConsole, "shop/search-console", api);
    expect(data).toMatchObject({ state: "no-property", account: null });

    expect((await call("DELETE", "", "own")).status).toBe(204);
    expect(forms.at(-1)?.get("token")).toBe("1//refresh");
    expect((await status()).source).toBeNull();
    expect((await read(SearchConsole, "shop/search-console", api)).data.state).toBe(
      "not-configured",
    );
  });

  test("stores nothing when the sign-in is cancelled, incomplete, expired or someone else's", async () => {
    const url = await consent();
    const cancelled = await callback(url, "own", "error=access_denied");
    expect(cancelled.headers.get("location")).toBe(`${returnTo}?google=cancelled`);
    for (const user of ["adm", null]) {
      const refused = await callback(url, user);
      expect(refused.headers.get("location")).toBe(`${returnTo}?google=failed`);
    }
    expect(forms).toEqual([]);
    granted = "openid";
    expect((await callback(url, "own")).headers.get("location")).toContain("google=failed");

    granted = scope;
    const late = await later.finish(
      "own",
      new URLSearchParams([...url.searchParams, ["code", "x"]]),
    );
    expect(late).toEqual({ ok: true, value: `${returnTo}?google=failed` });
    expect((await status()).source).toBeNull();
  });

  test("refuses a made-up state and a return address outside the dashboard", async () => {
    expect((await call("GET", "/callback?code=x&state=made-up", "own")).status).toBe(400);
    const sealed = await createSealer(secret).seal(JSON.stringify({ returnTo }), "token");
    expect((await call("GET", `/callback?code=x&state=${sealed}`, "own")).status).toBe(400);
    const elsewhere = { returnTo: "https://evil.test/dashboard" };
    expect((await call("POST", "/connect", "own", elsewhere)).status).toBe(400);
  });

  test("a changed secret means connecting again", async () => {
    await callback(await consent(), "own");
    const [row] = (
      await database.query<{ sealed_token: string }>("SELECT * FROM google_connections")
    ).rows;
    expect(await createSealer(secret).open(row?.sealed_token ?? "", "token")).toBe("1//refresh");
    expect(await createSealer("other").open(row?.sealed_token ?? "", "token")).toBeNull();
  });

  test("says what the API misses without an OAuth client", async () => {
    const response = await bare.handle(
      new Request("http://localhost/v2/search-console/connect", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: "test=own" },
        body: JSON.stringify({ returnTo }),
      }),
    );
    expect(response.status).toBe(503);
    expect(await response.text()).toContain("GOOGLE_CLIENT_ID");
  });
});

describe("the Google token", () => {
  test("signs a verifiable assertion and keeps the token until it expires", async () => {
    const keys = await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    );
    const der = Buffer.from(await crypto.subtle.exportKey("pkcs8", keys.privateKey));
    const label = "PRIVATE KEY";
    const credentials = readGoogleCredentials(
      JSON.stringify({
        type: "service_account",
        client_email: "spoar@test.iam.gserviceaccount.com",
        private_key: `-----BEGIN ${label}-----\n${der.toString("base64")}\n-----END ${label}-----\n`,
      }),
    );
    if (!credentials) throw new Error("the credentials were refused");
    const bodies: string[] = [];
    const token = googleToken({
      credentials,
      clock: () => now,
      send: async (_, init) => {
        bodies.push(await bodyOf(init));
        return Response.json({ access_token: "ya29.one", expires_in: 3600 });
      },
    });
    expect(await token()).toEqual({ ok: true, value: "ya29.one" });
    await token();
    expect(bodies).toHaveLength(1);
    const [head, claims, signature] = (new URLSearchParams(bodies[0]).get("assertion") ?? "").split(
      ".",
    );
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      keys.publicKey,
      Buffer.from(signature ?? "", "base64url"),
      new TextEncoder().encode(`${head}.${claims}`),
    );
    expect(valid).toBe(true);
  });

  test("refuses anything but a credentials file", () => {
    expect(readGoogleCredentials("not json")).toBeNull();
    expect(readGoogleCredentials('{"type":"service_account"}')).toBeNull();
  });
});

describe("the parts", () => {
  test("robots rules follow the longest match and Googlebot's own group", () => {
    const rules = parseRobots(
      "User-agent: *\nDisallow: /\n\nUser-agent: Googlebot\nDisallow: /a\nAllow: /a/b\nDisallow: /*.pdf$",
    );
    expect(rules.allows("/")).toBe(true);
    expect(rules.allows("/a/c")).toBe(false);
    expect(rules.allows("/a/b/c")).toBe(true);
    expect(rules.allows("/x/file.pdf")).toBe(false);
    expect(rules.allows("/x/file.pdf?v=1")).toBe(true);
    expect(parseRobots("User-agent: *\nDisallow:").allows("/x")).toBe(true);
  });

  test("the HTML reader leaves out scripts and svg titles", () => {
    const facts = parseHtml(
      "<html><head><title>Real &amp; true</title></head><body><svg><title>Icon</title></svg><script>a b c</script><p>two words</p><img src='http://x.test/a.png'></body></html>",
    );
    expect(facts.title).toBe("Real & true");
    expect(facts.words).toBe(2);
    expect(facts.images).toEqual({ total: 1, withoutAlt: 1, withoutSize: 1 });
    expect(facts.insecure).toEqual(["http://x.test/a.png"]);
  });

  test("a sitemap index lists its children", () => {
    const index = parseSitemap(
      "<sitemapindex><sitemap><loc>https://shop.test/a.xml</loc></sitemap></sitemapindex>",
    );
    expect(index).toEqual({ valid: true, pages: [], children: ["https://shop.test/a.xml"] });
    expect(parseSitemap("<html></html>").valid).toBe(false);
  });

  test("hosts", () => {
    for (const domain of ["localhost", "127.0.0.1", "0x7f.1", "[::1]", "db.internal", "nas.local"])
      expect([domain, siteHost(domain).ok]).toEqual([domain, false]);
    expect(siteHost("https://docs.shop.test/x")).toEqual({ ok: true, value: "docs.shop.test" });
    expect(parentHosts("www.docs.shop.test")).toEqual(["docs.shop.test", "shop.test"]);
  });

  test("a parent domain property covers a subdomain, its own comes first", () => {
    const parent = { siteUrl: "sc-domain:shop.test", permissionLevel: "siteOwner" };
    const own = { siteUrl: "https://docs.shop.test/", permissionLevel: "siteFullUser" };
    expect(pickProperty([parent], "docs.shop.test")?.id).toBe("sc-domain:shop.test");
    expect(pickProperty([parent, own], "docs.shop.test")).toMatchObject({
      id: "https://docs.shop.test/",
      filtered: false,
    });
    expect(pickProperty([parent], "other.test")).toBeNull();
  });

  test("the fetcher stops at its budget", async () => {
    const site = siteFetcher({ host: "shop.test", send, clock: () => now, budget: 1 });
    expect((await site.get("https://shop.test/")).answered).toBe(true);
    expect(await site.get("https://shop.test/pricing")).toEqual({
      answered: false,
      reason: "the request limit was reached",
    });
  });
});
