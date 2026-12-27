import type {
  AddMember,
  GithubLookup,
  MemberList,
  MemberResponse,
  UpdateMember,
} from "@spoar/contract";

import { toBody } from "../body";
import type { ClientResult, Send } from "../types";

export type MembersAdmin = {
  list: () => ClientResult<MemberList>;
  lookup: (login: string) => ClientResult<GithubLookup>;
  add: (member: AddMember) => ClientResult<MemberResponse>;
  update: (login: string, changes: UpdateMember) => ClientResult<MemberResponse>;
  remove: (login: string) => ClientResult<null>;
  transferOwnership: (login: string) => ClientResult<MemberResponse>;
};

/**
 * @name membersAdmin
 * @description The member routes, owner only: the GitHub logins that may sign in. `lookup` asks
 * GitHub whether a login exists, `add` stores it with GitHub's casing and id, `update` changes its
 * role or projects, `remove` signs it out and takes it off the list, and `transferOwnership` makes a
 * signed-in member the owner and you an admin.
 *
 * @example
 * await membersAdmin(send).add({ login: "octocat", role: "analyst", projectIds: ["skriuw"] });
 */
export function membersAdmin(send: Send): MembersAdmin {
  function path(login: string) {
    return `/v2/members/${encodeURIComponent(login)}`;
  }

  return {
    list: () => send.json<MemberList>({ method: "GET", path: "/v2/members" }),
    lookup: (login) =>
      send.json<GithubLookup>({
        method: "GET",
        path: `/v2/members/lookup/${encodeURIComponent(login)}`,
      }),
    add: (member) =>
      send.json<MemberResponse>({ method: "POST", path: "/v2/members", body: toBody(member) }),
    update: (login, changes) =>
      send.json<MemberResponse>({ method: "PATCH", path: path(login), body: toBody(changes) }),
    remove: (login) => send.remove(path(login)),
    transferOwnership: (login) =>
      send.json<MemberResponse>({ method: "POST", path: `${path(login)}/transfer-ownership` }),
  };
}
