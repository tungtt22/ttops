import { api, bytes, type CleanupRun, type Preview, type ScanItem } from "../../api";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function checkboxLabel(text: string): { label: HTMLLabelElement; input: HTMLInputElement } {
  const label = el("label");
  const input = el("input");
  input.type = "checkbox";
  label.append(input, ` ${text}`);
  return { label, input };
}

const REFUSALS: Record<string, string> = {
  protected: "protected system or credential location",
  notSelectable: "can only be reviewed, not removed",
  keepOneCopy: "keeping one copy of these duplicates",
  appNotRemovable: "app is open or made by Apple",
  unknown: "no longer found; scan again",
};

export interface CleanupDialogParts {
  nodes: Node[];
  permanentInput?: HTMLInputElement;
  appDataInput?: HTMLInputElement;
  ackInput: HTMLInputElement;
}

/** Uninstall dialog state: whether app data is removed too. */
export interface UninstallChoice { removeAppData: boolean; leftoverCount: number; openApps: string[]; }

/**
 * Builds the preview body with DOM nodes only. Labels, paths and refusal reasons
 * come from the filesystem or backend, so they are set through `textContent`
 * and never parsed as HTML.
 */
export function buildCleanupDialog(preview: Preview, selected: ScanItem[], allowPermanent: boolean, permanentChosen: boolean, uninstall?: UninstallChoice): CleanupDialogParts {
  const list = el("ul");
  for (const item of preview.items) {
    const entry = el("li", `${item.label} · ${bytes(item.sizeBytes)} · `);
    entry.append(el("strong", item.action === "permanent" ? "Deleted for good" : "Moved to Trash"));
    if (item.details.length) {
      const details = el("details");
      const inner = el("ul");
      for (const detail of item.details.slice(0, 200)) {
        const li = el("li");
        li.append(el("code", detail));
        inner.append(li);
      }
      details.append(el("summary", `Show ${item.details.length} ${item.details.length === 1 ? "file" : "files"}`), inner);
      entry.append(details);
    }
    list.append(entry);
  }

  const count = `${preview.items.length} ${preview.items.length === 1 ? (uninstall ? "app" : "item") : (uninstall ? "apps" : "items")}`;
  const nodes: Node[] = uninstall
    ? [el("h2", `Uninstall ${count}?`), el("p", `The ${preview.items.length === 1 ? "app is" : "apps are"} deleted for good, freeing ${bytes(preview.totalBytes)}. Apps from the App Store may ask for your Mac password.`), list]
    : [el("h2", "Check before removing"), el("p", `${count} will be removed, freeing ${bytes(preview.totalBytes)}. Nothing happens until you confirm.`), list];
  if (preview.refused.length) {
    const reasons = preview.refused.map((r) => `${selected.find((s) => s.id === r.itemId)?.label ?? r.itemId} (${REFUSALS[r.reason] ?? r.reason})`).join("; ");
    nodes.push(el("p", `Left out to keep your Mac safe (${preview.refused.length}): ${reasons}`));
  }

  let appDataInput: HTMLInputElement | undefined;
  if (uninstall?.openApps.length) {
    const names = uninstall.openApps;
    const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
    const one = names.length === 1;
    const warn = el("p", `${list} ${one ? "is" : "are"} open. TTops will quit ${one ? "it" : "them"} first. Save your work in ${one ? "it" : "them"} before you continue.`);
    warn.className = "dialog-warn";
    nodes.push(warn);
  }
  if (uninstall) {
    const option = checkboxLabel(`Also delete app data: caches, settings and logs (${uninstall.leftoverCount} ${uninstall.leftoverCount === 1 ? "item" : "items"})`);
    option.input.id = "app-data";
    option.input.checked = uninstall.removeAppData;
    option.input.disabled = uninstall.leftoverCount === 0;
    appDataInput = option.input;
    nodes.push(option.label);
  }

  let permanentInput: HTMLInputElement | undefined;
  if (allowPermanent) {
    const option = checkboxLabel("Delete for good instead of moving to the Trash (cannot be undone)");
    option.input.id = "permanent";
    option.input.checked = permanentChosen;
    permanentInput = option.input;
    nodes.push(option.label);
  }

  const ack = checkboxLabel(uninstall ? "I understand these apps cannot be recovered" : "I understand these files cannot be recovered");
  ack.label.id = "ack";
  ack.label.hidden = !preview.requiresIrreversibleAck;
  nodes.push(ack.label);

  const form = el("form");
  form.method = "dialog";
  const cancel = el("button", "Cancel");
  cancel.value = "cancel";
  const permanentRun = preview.items.some((item) => item.action === "permanent");
  const confirm = el("button", uninstall ? "Uninstall for good" : permanentRun ? "Delete for good" : "Move to Trash");
  confirm.className = permanentRun ? "danger" : "primary";
  confirm.value = "confirm";
  const sync = () => { confirm.disabled = preview.items.length === 0 || (preview.requiresIrreversibleAck && !ack.input.checked); };
  ack.input.addEventListener("change", sync);
  sync();
  form.append(cancel, confirm);
  nodes.push(form);

  return { nodes, permanentInput, appDataInput, ackInput: ack.input };
}

const SKIPS: Record<string, string> = {
  noLongerExists: "already gone",
  protected: "protected",
  inUse: "in use",
  permissionDenied: "no permission",
  locked: "locked",
  cannotMoveToTrash: "could not move to the Trash",
  failed: "failed",
};

/** One sentence describing a finished run; `verb` is e.g. "removing" or "uninstalling". */
export function runSummary(run: CleanupRun, verb: string): { text: string; ok: boolean } {
  const skipped = run.results.filter((result) => result.outcome === "skipped");
  const done = run.results.length - skipped.length;
  const unit = (count: number) => `${count} ${count === 1 ? "item" : "items"}`;
  let text = `Freed ${bytes(run.freedBytes)} by ${verb} ${unit(done)}.`;
  if (skipped.length) {
    const shown = skipped.slice(0, 3).map((result) => `${result.label} (${SKIPS[result.reason ?? ""] ?? result.reason ?? "failed"})`);
    text += ` ${unit(skipped.length)} could not be removed: ${shown.join(", ")}${skipped.length > 3 ? ", …" : ""}.`;
  }
  return { text, ok: skipped.length === 0 };
}

/** Preview → confirm → run. The backend preview is authoritative: it shows every
 *  item with its action, refusals, and whether an irreversible acknowledgement is needed. */
export async function confirmCleanup(scanId: string, selected: ScanItem[], options: { allowPermanent?: boolean; uninstall?: boolean } = {}): Promise<CleanupRun | undefined> {
  const allowPermanent = options.allowPermanent ?? true;
  let permanentChosen = false;
  // App data is kept unless the user opts in for this uninstall.
  const uninstall: UninstallChoice | undefined = options.uninstall
    ? {
      removeAppData: false,
      leftoverCount: selected.reduce((sum, item) => sum + Math.max(0, item.details.length - 1), 0),
      openApps: selected.filter((item) => item.guidance?.startsWith("Open now")).map((item) => item.label),
    }
    : undefined;
  const ids = selected.map((item) => item.id);
  let preview = await api.preview(scanId, ids, permanentChosen, uninstall?.removeAppData ?? false, Boolean(uninstall));
  const dialog = el("dialog");
  dialog.className = "dialog";
  let ackInput!: HTMLInputElement;
  const render = () => {
    const parts = buildCleanupDialog(preview, selected, allowPermanent, permanentChosen, uninstall);
    dialog.replaceChildren(...parts.nodes);
    ackInput = parts.ackInput;
    const appData = parts.appDataInput;
    if (appData && uninstall) {
      appData.onchange = async () => { uninstall.removeAppData = appData.checked; preview = await api.preview(scanId, ids, permanentChosen, uninstall.removeAppData, true); render(); };
    }
    const permanent = parts.permanentInput;
    if (permanent) {
      // A new preview is requested so the backend decides each item's action.
      permanent.onchange = async () => { permanentChosen = permanent.checked; preview = await api.preview(scanId, ids, permanentChosen, uninstall?.removeAppData ?? false, Boolean(uninstall)); render(); };
    }
  };
  render();
  document.body.append(dialog);
  dialog.showModal();
  await new Promise<void>((resolve) => dialog.addEventListener("close", () => resolve(), { once: true }));
  let run: CleanupRun | undefined;
  try {
    if (dialog.returnValue === "confirm") {
      const acknowledged = !preview.requiresIrreversibleAck || ackInput.checked;
      if (!acknowledged) throw new Error("Permanent cleanup requires acknowledgement");
      run = await api.run(preview.id, acknowledged);
    }
  } finally { dialog.remove(); }
  return run;
}
