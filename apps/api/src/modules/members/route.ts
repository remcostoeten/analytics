import {
  AddMember,
  AuditList,
  GithubLookup,
  MemberList,
  MemberResponse,
  UpdateMember,
} from "@spoar/contract";
import { Elysia, t } from "elysia";

import type { AccessDeps } from "../../access/types";
import { listAudit } from "../audit/service";
import { pagingQuery } from "../reads/query";
import { access } from "../../plugins/access";
import { rejectWith } from "../../plugins/error-handler";
import { errorResponses } from "../../plugins/error-responses";
import type { GithubDirectory } from "./github";
import {
  addMember,
  listMembers,
  lookupLogin,
  removeMember,
  transferOwnership,
  updateMember,
} from "./service";

const tags = ["Members"];
const loginParams = t.Object({
  login: t.String({ description: "A GitHub login from `GET /v2/members`." }),
});

/**
 * @name membersModule
 * @description `/v2/members` for the organization owner: the GitHub logins that may sign in, adding
 * one after GitHub confirms it exists, changing its role and projects, removing it, and the
 * GitHub lookup the add form uses, the ownership transfer, and the audit log at `/v2/admin/audit`.
 *
 * @example
 * app.use(membersModule(deps, github, docsBase));
 */
export function membersModule(deps: AccessDeps, github: GithubDirectory, docsBase: string) {
  const reject = rejectWith(docsBase);

  return new Elysia({ name: "members" })
    .use(access(deps, docsBase))
    .get(
      "/members",
      async ({ caller, set }) => {
        const listed = await listMembers(deps, caller);
        return listed.ok ? { data: listed.value, nextCursor: null } : reject(listed.error, set);
      },
      {
        access: "admin",
        response: { 200: MemberList, ...errorResponses },
        detail: {
          summary: "List members",
          description:
            "Owner only. Every GitHub login on the sign-in allowlist, with its role, projects and whether it has signed in.",
          tags,
        },
      },
    )
    .get(
      "/admin/audit",
      async ({ caller, request, set }) => {
        const listed = await listAudit(deps, caller, new URL(request.url).searchParams);
        return listed.ok ? listed.value : reject(listed.error, set);
      },
      {
        query: pagingQuery,
        access: "admin",
        response: { 200: AuditList, ...errorResponses },
        detail: {
          summary: "List the audit log",
          description:
            "Owner only. Changes to members, ownership, API tokens and project keys, newest first, with who made them and the fields before and after. Keys and token values are never stored.",
          tags,
        },
      },
    )
    .get(
      "/members/lookup/:login",
      async ({ caller, params, set }) => {
        const found = await lookupLogin(github, caller, params.login);
        return found.ok ? { data: found.value } : reject(found.error, set);
      },
      {
        params: loginParams,
        access: "admin",
        response: { 200: GithubLookup, ...errorResponses },
        detail: {
          summary: "Look a GitHub login up",
          description:
            "Owner only. Asks GitHub whether the login exists and answers with its canonical casing, numeric id, name and avatar. `404` when GitHub has no such user, `503` when GitHub cannot be reached or its rate limit is reached.",
          tags,
        },
      },
    )
    .post(
      "/members",
      async ({ body, caller, set, status }) => {
        const added = await addMember(deps, github, caller, body);
        return added.ok ? status(201, { data: added.value }) : reject(added.error, set);
      },
      {
        access: "admin",
        body: AddMember,
        response: { 201: MemberResponse, ...errorResponses },
        detail: {
          summary: "Allow a GitHub login",
          description:
            "Owner only. The login must exist on GitHub; it is stored with GitHub's casing and numeric id, and only that account may sign in with it. The role and projects apply from its first sign-in. `409` when the login is already allowed.",
          tags,
        },
      },
    )
    .patch(
      "/members/:login",
      async ({ body, caller, params, set }) => {
        const changed = await updateMember(deps, caller, params.login, body);
        return changed.ok ? { data: changed.value } : reject(changed.error, set);
      },
      {
        params: loginParams,
        access: "admin",
        body: UpdateMember,
        response: { 200: MemberResponse, ...errorResponses },
        detail: {
          summary: "Change a member's role or projects",
          description:
            "Owner only. Applies to the allowlist entry and to the account once it has signed in. The owner's own entry cannot be changed.",
          tags,
        },
      },
    )
    .post(
      "/members/:login/transfer-ownership",
      async ({ caller, params, set }) => {
        const moved = await transferOwnership(deps, caller, params.login);
        return moved.ok ? { data: moved.value } : reject(moved.error, set);
      },
      {
        params: loginParams,
        access: "admin",
        response: { 200: MemberResponse, ...errorResponses },
        detail: {
          summary: "Transfer the ownership",
          description:
            "Owner only. The member becomes the owner and you become an admin of every project, in one statement. `409` when the member has not signed in yet or already owns.",
          tags,
        },
      },
    )
    .delete(
      "/members/:login",
      async ({ caller, params, set, status }) => {
        const removed = await removeMember(deps, caller, params.login);
        return removed.ok ? status(204, undefined) : reject(removed.error, set);
      },
      {
        params: loginParams,
        access: "admin",
        response: { 204: t.Void(), ...errorResponses },
        detail: {
          summary: "Remove a member",
          description:
            "Owner only. Takes the login off the allowlist and deletes its account and sessions, so it is signed out at once. The owner cannot be removed.",
          tags,
        },
      },
    );
}
