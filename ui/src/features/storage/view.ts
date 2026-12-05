import { listen } from "@tauri-apps/api/event";
import { api, bytes, type Scan, type ScanItem, type Settings } from "../../api";
import { card, el, row, setStatus } from "../../ui";
import { confirmCleanup } from "./clean";

interface ScanFinished { scanId: string; status: Scan["status"]; }

export async function storageView(root: HTMLElement): Promise<void> {
  root.innerHTML = `<section>
    <header class="page-head">
      <div><h1>Storage</h1><p class="subtitle">Scan read-only, review what was found, then move what you pick to the Trash.</p></div>
      <div class="toolbar"><button id="cancel" hidden disabled>Cancel</button><button id="clean" disabled>Clean selected</button><button class="primary" id="scan">Scan</button></div>
    </header>
    <div class="card usage" id="volume"><span class="hint">Loading volume…</span></div>
    <p class="status" id="status"></p>
    <div id="results"></div>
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
    setStatus(status, `Cleaning ${payload.done}/${payload.total}: ${payload.current.label}`, payload.done < payload.total);
  });

  scanButton.onclick = async () => {
    scanButton.disabled = true;
    setStatus(status, "Scanning read-only locations…", true);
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
    setStatus(status, "Cancelling scan…", true);
    try { await api.cancelScan(activeScanId); } catch (error) { setStatus(status, String(error)); cancelButton.disabled = false; }
  };
}

function usage(volume: { totalBytes: number; usedBytes: number; freeBytes: number }): Node[] {
  const ratio = volume.totalBytes ? volume.usedBytes / volume.totalBytes : 0;
  const top = el("div", "usage-top");
  const free = el("div");
  free.append(el("div", "usage-free", `${bytes(volume.freeBytes)} free`), el("div", "hint", "Startup disk"));
  top.append(free, el("span", "hint", `${bytes(volume.usedBytes)} used of ${bytes(volume.totalBytes)}`));
  const bar = el("div", ratio > 0.85 ? "bar high" : "bar");
  const fill = el("span");
  fill.style.width = `${Math.min(100, Math.round(ratio * 100))}%`;
  bar.append(fill);
  return [top, bar];
}

export function render(root: HTMLElement, scan: Scan): void {
  const status = root.querySelector("#status")!;
  setStatus(status, scan.status === "Cancelled" ? "Incomplete scan — partial results retained" : "Scan complete");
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
    clean.textContent = selected.length ? `Clean ${bytes(selected.reduce((sum, item) => sum + item.sizeBytes, 0))}` : "Clean selected";
  };
  results.replaceChildren(...Object.entries(groups).map(([category, items]) => group(category, items, updateClean)));
  updateClean();
  clean.onclick = async () => {
    const selected = selectedItems();
    try {
      const run = await confirmCleanup(scan.id, selected);
      if (!run) return;
      const skipped = run.results.filter((result) => result.outcome === "Skipped");
      setStatus(status, `Cleanup complete: ${bytes(run.freedBytes)} freed; ${run.results.length - skipped.length} succeeded; ${skipped.length} skipped${skipped.length ? ` (${skipped.map((result) => `${result.label}: ${result.reason ?? "failed"}`).join(", ")})` : ""}`);
    } catch (error) { setStatus(status, String(error)); }
  };
}

const TITLES: Record<string, string> = { A: "Safe caches", B: "Developer build outputs", C: "Large data to review" };

function meta(item: ScanItem): string {
  const parts: string[] = [];
  if (item.projectAgeDays !== undefined && item.projectAgeDays !== null) parts.push(`project untouched ${item.projectAgeDays} day(s)`);
  if (item.idleDays !== undefined && item.idleDays !== null) parts.push(`unused ${item.idleDays} day(s)`);
  if (item.duplicateGroup) parts.push(`duplicate group ${item.duplicateGroup.slice(-6)}`);
  if (item.details?.length) parts.push(`${item.details.length} detail(s) in preview`);
  if (item.guidance) parts.push(item.guidance);
  return parts.join(" · ");
}

function group(category: string, items: ScanItem[], onSelectionChange: () => void): HTMLElement {
  const total = items.reduce((sum, item) => sum + item.sizeBytes, 0);
  const boxes: HTMLInputElement[] = [];
  const controls: Node[] = [];
  if (category !== "C" && items.length) {
    // Category C is never part of "select all".
    const all = el("button", "link small", "Select all"); all.type = "button";
    all.onclick = () => { boxes.forEach((box) => { if (!box.disabled) box.checked = true; }); onSelectionChange(); };
    const none = el("button", "link small", "Select none"); none.type = "button";
    none.onclick = () => { boxes.forEach((box) => { box.checked = false; }); onSelectionChange(); };
    controls.push(all, none);
  }
  const { card: section, head } = card(TITLES[category], bytes(total), ...controls);
  head.querySelector(".badge")?.classList.add("accent");
  if (!items.length) {
    section.append(el("p", "empty", category === "B" ? "No build outputs found. Add a project folder in Scan settings, then scan again." : "No items found."));
    return section;
  }
  if (category === "C") section.append(el("p", "card-note", "Personal data: review and select items one by one."));
  const list = el("div", "rows");
  for (const item of [...items].sort((a, b) => b.sizeBytes - a.sizeBytes)) {
    const checkbox = el("input"); checkbox.type = "checkbox"; checkbox.dataset.id = item.id; checkbox.checked = item.preselected; checkbox.disabled = !item.selectable; checkbox.onchange = onSelectionChange;
    boxes.push(checkbox);
    list.append(row("label", checkbox, item.label, meta(item), bytes(item.sizeBytes)));
  }
  section.append(list);
  return section;
}

type RootKey = "projectRoots" | "reviewRoots";

async function settingsPanel(panel: HTMLDetailsElement): Promise<void> {
  let settings: Settings;
  const summary = el("summary", undefined, "Scan settings");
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
    const input = el("input"); input.placeholder = "Absolute folder path";
    const button = el("button", "small", "Add folder"); button.type = "button";
    button.onclick = () => { const value = input.value.trim(); if (value) void save({ ...settings, [key]: [...settings[key], value] }); };
    add.append(input, button);
    box.append(add);
    return box;
  };
  const draw = (message = "") => {
    const body = el("div", "card-body");
    body.append(
      roots("projectRoots", "Project folders · build outputs", "No project folders yet. Add one to find build outputs."),
      roots("reviewRoots", "Duplicate search folders · large data", "No folders yet. Add one, for example your Pictures or Downloads folder."),
    );
    const threshold = el("input"); threshold.type = "number"; threshold.min = "0.1"; threshold.step = "0.1"; threshold.style.width = "90px";
    threshold.value = String(+(settings.largeFileThresholdBytes / 2 ** 30).toFixed(2));
    threshold.onchange = () => void save({ ...settings, largeFileThresholdBytes: Math.round(Number(threshold.value) * 2 ** 30) });
    const group = el("div", "settings-group");
    const line = el("label", "add-row"); line.style.alignItems = "center";
    line.append(threshold, el("span", "hint", "GB and larger counts as a large file"));
    group.append(el("h3", undefined, "Large file threshold"), line);
    body.append(group);
    if (message) body.append(el("p", "status", message));
    panel.replaceChildren(summary, body);
  };
  const save = async (next: Settings) => {
    try { settings = await api.setSettings(next); draw("Saved. Scan again to update results."); }
    catch (error) { draw(`Not saved: ${String(error)}`); }
    panel.open = true;
  };
  draw();
}
