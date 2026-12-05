// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => ({ totalBytes: 100, usedBytes: 40, freeBytes: 60 })) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));
vi.mock("./clean", async (original) => ({
  ...(await original<typeof import("./clean")>()),
  confirmCleanup: vi.fn(async () => ({
    id: "run", freedBytes: 2_000_000_000,
    results: [
      { itemId: "a1", label: "npm cache", sizeBytes: 2_000_000_000, outcome: "succeeded" },
      { itemId: "a2", label: "pip cache", sizeBytes: 5, outcome: "skipped", reason: "inUse" },
    ],
  })),
}));

import type { ScanItem } from "../../api";
import { render } from "./view";

const item = (id: string, label: string): ScanItem => ({
  id, ruleId: "npm-cache", category: "A", label, sizeBytes: 10,
  selectable: true, preselected: true, permanentOnly: false, details: [],
});

describe("after a cleanup", () => {
  it("drops removed items, keeps skipped ones and announces the result", async () => {
    const root = document.createElement("div");
    root.innerHTML = `<div id="volume"></div><p id="status"></p><div id="results"></div><div id="action-bar"><span id="selection"></span><button id="clean"></button></div>`;
    document.body.replaceChildren(root);
    render(root, { id: "s", status: "complete", unscanned: [], items: [item("a1", "npm cache"), item("a2", "pip cache")] });

    root.querySelector<HTMLButtonElement>("#clean")!.click();
    await vi.waitFor(() => expect(document.querySelector(".toast")).not.toBeNull());

    const titles = Array.from(root.querySelectorAll(".item-title")).map((node) => node.textContent);
    expect(titles).toEqual(["pip cache"]);
    expect(document.querySelector(".toast")!.textContent).toContain("Freed 2 GB");
    expect(document.querySelector(".toast")!.textContent).toContain("1 item could not be removed");
  });
});
