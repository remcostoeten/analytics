import { describe, expect, expectTypeOf, test } from "bun:test";

import type { EventArgs, NoProps, Props, PropsArgs } from "../src/core/types";
import type { RequestContext, ServerArgs } from "../src/server/types";

type Events = {
  signup: { method: "email" | "github" };
  logout: NoProps;
};

declare function track<Name extends keyof Events>(
  name: Name,
  ...args: PropsArgs<Events, Name>
): void;
declare function serverTrack<Name extends keyof Events>(
  name: Name,
  ...args: ServerArgs<Events, Name>
): void;

function editorCatches() {
  // @ts-expect-error: method is email or github
  track("signup", { method: "twitter" });
  // @ts-expect-error: signup needs its props
  track("signup");
  // @ts-expect-error: logout takes no props in the browser
  track("logout", {});
  // @ts-expect-error: signup needs its props before the context
  serverTrack("signup", undefined, {});
}

describe("event argument types", () => {
  test("the type errors above stay type errors", () => {
    expect(editorCatches).toBeFunction();
  });

  test("the browser takes props only when the event has them", () => {
    expectTypeOf<PropsArgs<Events, "signup">>().toEqualTypeOf<
      [props: { method: "email" | "github" }]
    >();
    expectTypeOf<PropsArgs<Events, "logout">>().toEqualTypeOf<[]>();
    expectTypeOf<PropsArgs<Record<string, Props>, string>>().toEqualTypeOf<[props?: Props]>();
  });

  test("the server adds an optional context after the props", () => {
    expectTypeOf<ServerArgs<Events, "signup">>().toEqualTypeOf<
      [props: { method: "email" | "github" }, context?: RequestContext]
    >();
    expectTypeOf<ServerArgs<Events, "logout">>().toEqualTypeOf<
      [props?: NoProps, context?: RequestContext]
    >();
    expectTypeOf<ServerArgs<Record<string, Props>, string>>().toEqualTypeOf<
      [props?: Props, context?: RequestContext]
    >();
  });

  test("the empty case is the caller's choice", () => {
    expectTypeOf<EventArgs<Events, "logout", [props?: NoProps]>>().toEqualTypeOf<
      [props?: NoProps]
    >();
  });
});
