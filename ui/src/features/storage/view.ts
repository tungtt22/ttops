import { listen } from "@tauri-apps/api/event";
import { api, bytes, type Scan, type ScanItem, type Settings } from "../../api";
import { card, el, plural, row, setStatus } from "../../ui";
import { ruleIcon } from "../../icons";
import { confirmCleanup } from "./clean";

interface ScanFinished { scanId: string; status: Scan["status"]; }

export async function storageView(root: HTMLElement): Promise<void> {
  root.innerHTML = `<section>
    <header class="page-head">
      <div><h1>Storage</h1><p class="subtitle">Find space you can free up. Scanning never deletes anything: you pick what to remove, and you confirm it before anything changes.</p></div>
      <div class="toolbar"><button id="cancel" hidden disabled>Cancel</button><button class="primary" id="scan">Scan disk</button></div>
    </header>
    <div class="card usage" id="volume"><span class="hint">Loading volume…</span></div>
    <div class="card intro" id="intro">
      <h2>How it works</h2>
      <ol class="steps">
        <li><strong>Scan your disk.</strong> TTops looks for files you can safely remove. Nothing is deleted.</li>
        <li><strong>Tick what you want to remove.</strong> Results are grouped and sorted by size.</li>
        <li><strong>Check and confirm.</strong> You see the full list first; files go to the Trash.</li>
      </ol>
      <div><button class="primary large" id="intro-scan" type="button">Scan disk now</button></div>
    </div>
    <p class="status" id="status"></p>
    <div id="results"></div>
    <div class="action-bar" id="action-bar" hidden><span id="selection">Nothing selected yet. Tick items above.</span><button id="clean" disabled>Remove selected</button></div>
    <details class="card" id="settings"></details>
  </section>`;
  await settingsPanel(root.querySelector<HTMLDetailsElement>("#settings")!);
  const volumeBox = root.querySelector<HTMLElement>("#volume")!;
  try { volumeBox.replaceChildren(...usage(await api.volume())); } catch { volumeBox.replaceChildren(el("span", "hint", "Volume summary unavailable")); }

  const status = root.querySelector<HTMLElement>("#status")!;
  const scanButton = root.querySelector<HTMLButtonElement>("#scan")!;
  const cancelButton = root.querySelector<HTMLButtonElement>("#cancel")!;
  let activeScanId: string | undefined;
  let earlyFinishedScanId: string | undefined;
  const finishScan = async (scanId: string) => {
    activeScanId = undefined;
    cancelButton.hidden = true;
    cancelButton.disabled = true;
    scanButton.disabled = false;
    try { render(root, await api.getScan(scanId)); } catch (error) { setStatus(status, String(error)); }
  };
  await listen<ScanFinished>("scan://finished", ({ payload }) => {
    if (payload.scanId === activeScanId) void finishScan(payload.scanId);
    else earlyFinishedScanId = payload.scanId;
  });
  await listen<{ done: number; total: number; current: { label: string } }>("cleanup://progress", ({ payload }) => {
    setStatus(status, `Removing ${payload.done} of ${payload.total}: ${payload.current.label}`, payload.done < payload.total);
  });

  const intro = root.querySelector<HTMLElement>("#intro")!;
  root.querySelector<HTMLButtonElement>("#intro-scan")!.onclick = () => scanButton.click();
  scanButton.onclick = async () => {
    intro.hidden = true;
    scanButton.disabled = true;
    setStatus(status, "Scanning your disk… Nothing is deleted during a scan.", true);
    try {
      const started = await api.startScan();
      activeScanId = started.scanId;
      cancelButton.hidden = false;
      cancelButton.disabled = false;
      if (earlyFinishedScanId === activeScanId) void finishScan(activeScanId);
    } catch (error) {
      setStatus(status, String(error));
      scanButton.disabled = false;
    }
  };
  cancelButton.onclick = async () => {
    if (!activeScanId) return;
    cancelButton.disabled = true;
    setStatus(status, "Stopping the scan…", true);
    try { await api.cancelScan(activeScanId); } catch (error) { setStatus(status, String(error)); cancelButton.disabled = false; }
  };
}

function usage(volume: { totalBytes: number; usedBytes: number; freeBytes: number }): Node[] {
  const ratio = volume.totalBytes ? volume.usedBytes / volume.totalBytes : 0;
  const top = el("div", "usage-top");
  const free = el("div");
  free.append(el("div", "usage-free", `${bytes(volume.freeBytes)} available`), el("div", "hint", "on your startup disk"));
  top.append(free, el("span", "hint", `${bytes(volume.usedBytes)} of ${bytes(volume.totalBytes)} used`));
  const bar = el("div", ratio > 0.85 ? "bar high" : "bar");
  const fill = el("span");
  fill.style.width = `${Math.min(100, Math.round(ratio * 100))}%`;
  bar.append(fill);
  return [top, bar];
}

export function render(root: HTMLElement, scan: Scan): void {
  const status = root.querySelector("#status")!;
  const found = scan.items.reduce((sum, item) => sum + item.sizeBytes, 0);
  setStatus(status, scan.status === "Cancelled"
    ? `Scan stopped early. Showing what was found so far (${bytes(found)}).`
    : `Scan finished. Found ${bytes(found)} in ${plural(scan.items.length, "item")}. Tick what you want to remove.`);
  const groups: Record<string, ScanItem[]> = { A: [], B: [], C: [] };
  scan.items.forEach((item) => groups[item.category].push(item));
  const results = root.querySelector("#results")!;
  const clean = root.querySelector<HTMLButtonElement>("#clean")!;
  const selectedItems = () => scan.items.filter((item) => item.selectable && results.querySelector<HTMLInputElement>(`input[data-id="${CSS.escape(item.id)}"]`)?.checked);
  // Recomputed after every checkbox or bulk change, for every category.
  const updateClean = () => {
    const selected = selectedItems();
    clean.disabled = selected.length === 0;
    clean.className = selected.length ? "primary" : "";
    const total = bytes(selected.reduce((sum, item) => sum + item.sizeBytes, 0));
    clean.textContent = selected.length ? `Remove ${total}…` : "Remove selected";
    const summary = root.querySelector("#selection");
    if (summary) summary.textContent = selected.length ? `${plural(selected.length, "item")} selected · ${total}` : "Nothing selected yet. Tick items above.";
  };
  results.replaceChildren(...Object.entries(groups).map(([category, items]) => group(category, items, updateClean)));
  updateClean();
  const bar = root.querySelector<HTMLElement>("#action-bar");
  if (bar) bar.hidden = false;
  clean.onclick = async () => {
    const selected = selectedItems();
    try {
      const run = await confirmCleanup(scan.id, selected);
      if (!run) return;
      const skipped = run.results.filter((result) => result.outcome === "Skipped");
      setStatus(status, `Done. Freed ${bytes(run.freedBytes)} by removing ${plural(run.results.length - skipped.length, "item")}.${skipped.length ? ` ${plural(skipped.length, "item")} could not be removed: ${skipped.map((result) => `${result.label} (${result.reason ?? "failed"})`).join(", ")}.` : ""} Scan again to refresh the list.`);
    } catch (error) { setStatus(status, String(error)); }
  };
}

const TITLES: Record<string, string> = { A: "Caches", B: "Project build folders", C: "Large and duplicate files" };
const NOTES: Record<string, string> = {
  A: "Temporary files that apps recreate on their own. Safe to remove.",
  B: "Folders such as node_modules or target inside your projects. They are rebuilt the next time you build.",
  C: "These may be your own files. Check each one before you remove it.",
};

function meta(item: ScanItem): string {
  const parts: string[] = [];
  if (item.projectAgeDays !== undefined && item.projectAgeDays !== null) parts.push(`project last changed ${plural(item.projectAgeDays, "day")} ago`);
  if (item.idleDays !== undefined && item.idleDays !== null) parts.push(`not opened for ${plural(item.idleDays, "day")}`);
  if (item.duplicateGroup) parts.push(`duplicate copy (set ${item.duplicateGroup.slice(-6)})`);
  if (item.details?.length) parts.push(plural(item.details.length, "file"));
  if (item.guidance) parts.push(item.guidance);
  return parts.join(" · ");
}

function group(category: string, items: ScanItem[], onSelectionChange: () => void): HTMLElement {
  const total = items.reduce((sum, item) => sum + item.sizeBytes, 0);
  const boxes: HTMLInputElement[] = [];
  const syncs: (() => void)[] = [];
  const changed = () => { syncs.forEach((sync) => sync()); onSelectionChange(); };
  const controls: Node[] = [];
  if (category !== "C" && items.length) {
    // Category C is never part of "select all".
    const all = el("button", "link small", "Select all"); all.type = "button";
    all.onclick = () => { boxes.forEach((box) => { if (!box.disabled) box.checked = true; }); changed(); };
    const none = el("button", "link small", "Select none"); none.type = "button";
    none.onclick = () => { boxes.forEach((box) => { box.checked = false; }); changed(); };
    controls.push(all, none);
  }
  const { card: section, head } = card(TITLES[category], bytes(total), ...controls);
  head.querySelector(".badge")?.classList.add("accent");
  if (!items.length) {
    section.append(el("p", "empty", category === "B" ? "Nothing found. Add your projects folder under Scan settings below, then scan again." : category === "C" ? "Nothing found. Add a folder to check under Scan settings below." : "Nothing to remove here."));
    return section;
  }
  section.append(el("p", "card-note", NOTES[category]));
  const checkboxFor = (item: ScanItem) => {
    const checkbox = el("input"); checkbox.type = "checkbox"; checkbox.dataset.id = item.id; checkbox.checked = item.preselected; checkbox.disabled = !item.selectable; checkbox.onchange = changed;
    boxes.push(checkbox);
    return checkbox;
  };
  const entries: { size: number; node: HTMLElement }[] = [];
  const trash = items.filter((item) => item.ruleId === "trash");
  if (trash.length) entries.push({ size: trash.reduce((sum, item) => sum + item.sizeBytes, 0), node: trashGroup(trash, checkboxFor, changed, syncs) });
  for (const item of items.filter((entry) => entry.ruleId !== "trash")) {
    entries.push({ size: item.sizeBytes, node: row("label", checkboxFor(item), item.label, meta(item), bytes(item.sizeBytes), ruleIcon(item.ruleId)) });
  }
  const list = el("div", "rows");
  list.append(...entries.sort((a, b) => b.size - a.size).map((entry) => entry.node));
  section.append(list);
  return section;
}

/** All Trash entries as one row; the individual files stay reachable under "Show files". */
function trashGroup(items: ScanItem[], checkboxFor: (item: ScanItem) => HTMLInputElement, changed: () => void, syncs: (() => void)[]): HTMLElement {
  const total = items.reduce((sum, item) => sum + item.sizeBytes, 0);
  const children = [...items].sort((a, b) => b.sizeBytes - a.sizeBytes).map((item) => ({ item, box: checkboxFor(item) }));
  const all = el("input"); all.type = "checkbox"; all.dataset.group = "trash";
  all.onchange = () => { children.forEach(({ box }) => { if (!box.disabled) box.checked = all.checked; }); changed(); };
  const sync = () => {
    const ticked = children.filter(({ box }) => box.checked).length;
    all.checked = ticked > 0 && ticked === children.length;
    all.indeterminate = ticked > 0 && ticked < children.length;
  };
  syncs.push(sync);
  sync();
  const wrapper = el("div", "group");
  wrapper.append(row("label", all, `Empty Trash · ${plural(items.length, "item")}`, "Deleted for good: files in the Trash cannot be recovered afterwards.", bytes(total), ruleIcon("trash")));
  const details = el("details", "group-files");
  details.append(el("summary", undefined, "Show files"));
  const inner = el("div", "rows");
  for (const { item, box } of children) inner.append(row("label", box, item.label.replace(/^Trash · /, ""), "", bytes(item.sizeBytes)));
  details.append(inner);
  wrapper.append(details);
  return wrapper;
}

type RootKey = "projectRoots" | "reviewRoots";

async function settingsPanel(panel: HTMLDetailsElement): Promise<void> {
  let settings: Settings;
  const summary = el("summary", undefined, "Scan settings — which folders to check");
  try { settings = await api.getSettings(); } catch (error) { panel.replaceChildren(summary, el("p", "empty", `Settings unavailable: ${String(error)}`)); return; }
  const roots = (key: RootKey, title: string, empty: string) => {
    const box = el("div", "settings-group");
    box.append(el("h3", undefined, title));
    if (!settings[key].length) box.append(el("p", "hint", empty));
    for (const root of settings[key]) {
      const line = el("div", "path-row");
      const remove = el("button", "link small", "Remove"); remove.type = "button";
      remove.onclick = () => void save({ ...settings, [key]: settings[key].filter((other) => other !== root) });
      line.append(el("span", undefined, root), remove); box.append(line);
    }
    const add = el("div", "add-row");
    const input = el("input"); input.placeholder = "Full folder path, starting with /";
    const button = el("button", "small", "Add folder"); button.type = "button";
    button.onclick = () => { const value = input.value.trim(); if (value) void save({ ...settings, [key]: [...settings[key], value] }); };
    add.append(input, button);
    box.append(add);
    return box;
  };
  const draw = (message = "") => {
    const body = el("div", "card-body");
    body.append(
      roots("projectRoots", "Where your code projects are", "None yet. Add the folder that holds your projects to find build folders you can remove."),
      roots("reviewRoots", "Folders to check for large and duplicate files", "None yet. Add a folder, for example Downloads or Pictures."),
    );
    const threshold = el("input"); threshold.type = "number"; threshold.min = "0.1"; threshold.step = "0.1"; threshold.style.width = "90px";
    threshold.value = String(+(settings.largeFileThresholdBytes / 2 ** 30).toFixed(2));
    threshold.onchange = () => void save({ ...settings, largeFileThresholdBytes: Math.round(Number(threshold.value) * 2 ** 30) });
    const group = el("div", "settings-group");
    const line = el("label", "add-row"); line.style.alignItems = "center";
    line.append(threshold, el("span", "hint", "GB or bigger counts as a large file"));
    group.append(el("h3", undefined, "Large file size"), line);
    body.append(group);
    if (message) body.append(el("p", "status", message));
    panel.replaceChildren(summary, body);
  };
  const save = async (next: Settings) => {
    try { settings = await api.setSettings(next); draw("Saved. Run a new scan to see updated results."); }
    catch (error) { draw(`Could not save: ${String(error)}`); }
    panel.open = true;
  };
  draw();
}
