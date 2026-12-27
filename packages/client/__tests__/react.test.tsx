import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { ok } from "@spoar/shared/result";
import { act } from "react";
import { createRoot } from "react-dom/client";

import { useClientRead } from "../src/react/index";

beforeAll(() => {
  GlobalRegistrator.register();
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

describe("useClientRead", () => {
  test("loads, refreshes and reads again for a new key", async () => {
    const calls: string[] = [];
    function Name({ project }: { project: string }) {
      const read = useClientRead(async () => {
        calls.push(project);
        return ok(`${project} ${calls.length}`);
      }, [project]);
      return (
        <button type="button" onClick={read.refresh}>
          {read.value ?? read.status}
        </button>
      );
    }
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);

    await act(async () => root.render(<Name project="docs" />));
    expect(container.textContent).toBe("docs 1");
    await act(async () => container.querySelector("button")?.click());
    expect(container.textContent).toBe("docs 2");
    await act(async () => root.render(<Name project="shop" />));
    expect(container.textContent).toBe("shop 3");
    await act(async () => root.unmount());
  });
});
