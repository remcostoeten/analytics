import { CreatedToken, CreateToken, TokenList } from "@spoar/contract";
import { Elysia, t } from "elysia";

import type { AccessDeps } from "../../access/types";
import { access } from "../../plugins/access";
import { rejectWith } from "../../plugins/error-handler";
import { recordAudit } from "../audit/record";
import { errorResponses } from "../../plugins/error-responses";
import { createToken, listTokens, revokeToken } from "./service";

const tags = ["Tokens"];
const tokenParams = t.Object({
  token: t.String({ description: "The token id (`tok_...`) from `GET /v2/tokens`." }),
});

/**
 * @name tokensModule
 * @description `/v2/tokens` for organization admins: list API tokens without their values, create
 * one (its value is returned once), and revoke one.
 *
 * @example
 * app.use(tokensModule(deps, docsBase));
 */
export function tokensModule(deps: AccessDeps, docsBase: string) {
  const reject = rejectWith(docsBase);

  return new Elysia({ name: "tokens" })
    .use(access(deps, docsBase))
    .get(
      "/tokens",
      async ({ set }) => {
        const listed = await listTokens(deps);
        return listed.ok ? { data: listed.value, nextCursor: null } : reject(listed.error, set);
      },
      {
        access: "admin",
        response: { 200: TokenList, ...errorResponses },
        detail: {
          summary: "List API tokens",
          description: "Token values are never returned.",
          tags,
        },
      },
    )
    .post(
      "/tokens",
      async ({ body, caller, set, status }) => {
        const created = await createToken(deps, body);
        if (!created.ok) return reject(created.error, set);
        const { id, name, scope, projectIds, expiresAt } = created.value;
        await recordAudit(deps, caller, {
          action: "token.create",
          target: id,
          after: { name, scope, projectIds, expiresAt },
        });
        return status(201, { data: created.value });
      },
      {
        access: "admin",
        body: CreateToken,
        response: { 201: CreatedToken, ...errorResponses },
        detail: {
          summary: "Create an API token",
          description:
            "Scope `read`, `sql` or `admin`, limited to `projectIds` or all projects when null. The token is in this response only.",
          tags,
        },
      },
    )
    .delete(
      "/tokens/:token",
      async ({ caller, params, set, status }) => {
        const revoked = await revokeToken(deps, params.token);
        if (!revoked.ok) return reject(revoked.error, set);
        await recordAudit(deps, caller, { action: "token.revoke", target: params.token });
        return status(204, undefined);
      },
      {
        params: tokenParams,
        access: "admin",
        response: { 204: t.Void(), ...errorResponses },
        detail: { summary: "Revoke an API token", description: "It stops working at once.", tags },
      },
    );
}
