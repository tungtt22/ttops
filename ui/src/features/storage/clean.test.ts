// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

import type { Preview, ScanItem } from "../../api";
import { buildCleanupDialog } from "./clean";

const PAYLOAD = `<img src=x onerror="window.__pwned=1"><b>bold</b>`;

const scanItem = (id: string, label: string): ScanItem => ({ id, label } as ScanItem);

const preview = (overrides: Partial<Preview> = {}): Preview => ({
  id: "p", totalBytes: 10, requiresIrreversibleAck: false,
  items: [{ itemId: "a", label: PAYLOAD, sizeBytes: 10, action: "trash", details: [PAYLOAD] }],
  refused: [{ itemId: "b", reason: PAYLOAD }],
  ...overrides,
});

function mount(parts: { nodes: Node[] }): HTMLDialogElement {
  const dialog = document.createElement("dialog");
  dialog.replaceChildren(...parts.nodes);
  document.body.append(dialog);
  return dialog;
}

describe("cleanup preview dialog", () => {
  it("renders markup-bearing labels, details and refusal reasons literally", () => {
    const dialog = mount(buildCleanupDialog(preview(), [scanItem("b", PAYLOAD)], true, false));
    expect(dialog.querySelector("img")).toBeNull();
    expect(dialog.querySelector("b")).toBeNull();
    expect(dialog.querySelector("[onerror]")).toBeNull();
    expect(dialog.textContent).toContain(PAYLOAD);
    expect(dialog.querySelector("code")!.textContent).toBe(PAYLOAD);
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
    dialog.remove();
  });

  it("keeps the confirmation controls", () => {
    const safe = preview({ items: [{ itemId: "a", label: "cache", sizeBytes: 1, action: "permanent", details: [] }], refused: [], requiresIrreversibleAck: true });
    const parts = buildCleanupDialog(safe, [], true, true);
    const dialog = mount(parts);
    expect(parts.permanentInput!.checked).toBe(true);
    expect(dialog.querySelector<HTMLElement>("#ack")!.hidden).toBe(false);
    expect(Array.from(dialog.querySelectorAll("button")).map((b) => b.value)).toEqual(["cancel", "confirm"]);

    const none = buildCleanupDialog(preview({ items: [], refused: [] }), [], false, false);
    expect(none.permanentInput).toBeUndefined();
    const confirm = mount(none).querySelector<HTMLButtonElement>('button[value="confirm"]')!;
    expect(confirm.disabled).toBe(true);
  });
});

describe("uninstall dialog", () => {
  const apps = preview({
    requiresIrreversibleAck: true, refused: [],
    items: [{ itemId: "a", label: "Zoom", sizeBytes: 10, action: "permanent", details: ["/Applications/Zoom.app"] }],
  });

  it("offers app data removal off by default and needs the acknowledgement", () => {
    const parts = buildCleanupDialog(apps, [scanItem("a", "Zoom")], false, false, { removeAppData: false, leftoverCount: 3, openApps: ["Zoom"] });
    const dialog = mount(parts);
    expect(dialog.querySelector("h2")!.textContent).toBe("Uninstall 1 app?");
    expect(dialog.querySelector(".dialog-warn")!.textContent).toBe("Zoom is open. TTops will quit it first. Save your work in it before you continue.");
    expect(parts.appDataInput!.checked).toBe(false);
    expect(parts.permanentInput).toBeUndefined();
    const confirm = dialog.querySelector<HTMLButtonElement>('button[value="confirm"]')!;
    expect(confirm.textContent).toBe("Uninstall for good");
    expect(confirm.disabled).toBe(true);
    parts.ackInput.checked = true; parts.ackInput.dispatchEvent(new Event("change"));
    expect(confirm.disabled).toBe(false);
  });
});

describe("permanent deletes are labelled as permanent", () => {
  it("names the action and uses the red button", () => {
    const parts = buildCleanupDialog(preview({ requiresIrreversibleAck: true, refused: [{ itemId: "x", reason: "appNotRemovable" }],
      items: [{ itemId: "a", label: "Trash · old.dmg", sizeBytes: 5, action: "permanent", details: [] }] }), [scanItem("x", "Slack")], false, false);
    const dialog = mount(parts);
    expect(dialog.querySelector("li strong")!.textContent).toBe("Deleted for good");
    const confirm = dialog.querySelector<HTMLButtonElement>('button[value="confirm"]')!;
    expect(confirm.textContent).toBe("Delete for good");
    expect(confirm.className).toBe("danger");
    expect(dialog.textContent).toContain("Slack (app is open or made by Apple)");
  });
});
