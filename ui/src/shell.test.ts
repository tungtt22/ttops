// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

import type { Feature } from "./features/registry";
import { createShell } from "./shell";

describe("tabs", () => {
  it("mounts each tab once and keeps its state when switching", async () => {
    const mountStorage = vi.fn((root: HTMLElement) => { root.innerHTML = "<p id='result'>scan result</p>"; });
    const mountApps = vi.fn((root: HTMLElement) => { root.innerHTML = "<p>apps</p>"; });
    const features: Feature[] = [
      { id: "storage", label: "Storage", icon: "", mount: mountStorage },
      { id: "apps", label: "Apps", icon: "", mount: mountApps },
    ];
    const app = document.createElement("div");
    document.body.replaceChildren(app);
    await createShell(app, features);
    const tab = (label: string) => Array.from(app.querySelectorAll<HTMLButtonElement>(".nav-item")).find((b) => b.textContent === label)!;
    const panel = (id: string) => app.querySelector<HTMLElement>(`[data-feature="${id}"]`)!;

    app.querySelector("#result")!.textContent = "changed by a scan";
    tab("Apps").click();
    await Promise.resolve();
    tab("Storage").click();
    await Promise.resolve();

    expect(mountStorage).toHaveBeenCalledTimes(1);
    expect(mountApps).toHaveBeenCalledTimes(1);
    expect(app.querySelector("#result")!.textContent).toBe("changed by a scan");
    expect(panel("storage").hidden).toBe(false);
    expect(panel("apps").hidden).toBe(true);
    expect(tab("Storage").classList.contains("active")).toBe(true);
  });
});
