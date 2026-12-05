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
  Protected: "protected system or credential location",
  NotSelectable: "can only be reviewed, not removed",
  KeepOneCopy: "keeping one copy of these duplicates",
  AppNotRemovable: "app is open or made by Apple",
  Unknown: "no longer found; scan again",
};

export interface CleanupDialogParts {
  nodes: Node[];
  permanentInput?: HTMLInputElement;
  ackInput: HTMLInputElement;
}

/**
 * Builds the preview body with DOM nodes only. Labels, paths and refusal reasons
 * come from the filesystem or backend, so they are set through `textContent`
 * and never parsed as HTML.
 */
export function buildCleanupDialog(preview: Preview, selected: ScanItem[], allowPermanent: boolean, permanentChosen: boolean): CleanupDialogParts {
  const list = el("ul");
  for (const item of preview.items) {
    const entry = el("li", `${item.label} · ${bytes(item.sizeBytes)} · `);
    entry.append(el("strong", item.action === "Permanent" ? "Deleted for good" : "Moved to Trash"));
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

  const nodes: Node[] = [el("h2", "Check before removing"), el("p", `${preview.items.length} ${preview.items.length === 1 ? "item" : "items"} will be removed, freeing ${bytes(preview.totalBytes)}. Nothing happens until you confirm.`), list];
  if (preview.refused.length) {
    const reasons = preview.refused.map((r) => `${selected.find((s) => s.id === r.itemId)?.label ?? r.itemId} (${REFUSALS[r.reason] ?? r.reason})`).join("; ");
    nodes.push(el("p", `Left out to keep your Mac safe (${preview.refused.length}): ${reasons}`));
  }

  let permanentInput: HTMLInputElement | undefined;
  if (allowPermanent) {
    const option = checkboxLabel("Delete for good instead of moving to the Trash (cannot be undone)");
    option.input.id = "permanent";
    option.input.checked = permanentChosen;
    permanentInput = option.input;
    nodes.push(option.label);
  }

  const ack = checkboxLabel("I understand these files cannot be recovered");
  ack.label.id = "ack";
  ack.label.hidden = !preview.requiresIrreversibleAck;
  nodes.push(ack.label);

  const form = el("form");
  form.method = "dialog";
  const cancel = el("button", "Cancel");
  cancel.value = "cancel";
  const permanentRun = preview.items.some((item) => item.action === "Permanent");
  const confirm = el("button", permanentRun ? "Delete for good" : "Move to Trash");
  confirm.className = permanentRun ? "danger" : "primary";
  confirm.value = "confirm";
  confirm.disabled = preview.items.length === 0;
  form.append(cancel, confirm);
  nodes.push(form);

  return { nodes, permanentInput, ackInput: ack.input };
}

/** Preview → confirm → run. The backend preview is authoritative: it shows every
 *  item with its action, refusals, and whether an irreversible acknowledgement is needed. */
export async function confirmCleanup(scanId: string, selected: ScanItem[], options: { allowPermanent?: boolean } = {}): Promise<CleanupRun | undefined> {
  const allowPermanent = options.allowPermanent ?? true;
  let permanentChosen = false;
  let preview = await api.preview(scanId, selected.map((item) => item.id), permanentChosen);
  const dialog = el("dialog");
  dialog.className = "dialog";
  let ackInput!: HTMLInputElement;
  const render = () => {
    const parts = buildCleanupDialog(preview, selected, allowPermanent, permanentChosen);
    dialog.replaceChildren(...parts.nodes);
    ackInput = parts.ackInput;
    const permanent = parts.permanentInput;
    if (permanent) {
      // A new preview is requested so the backend decides each item's action.
      permanent.onchange = async () => { permanentChosen = permanent.checked; preview = await api.preview(scanId, selected.map((item) => item.id), permanentChosen); render(); };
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
