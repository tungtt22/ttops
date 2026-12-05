import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { api, bytes, type Scan, type ScanItem } from "../../api";
import { card, el, plural, row, setStatus, toast } from "../../ui";
import { ruleIcon, showImage } from "../../icons";
import { confirmCleanup, runSummary } from "../storage/clean";

let unlisten: UnlistenFn | undefined;

/** Icons are cached per app path and fetched a few at a time. */
const iconCache = new Map<string, Promise<string | null>>();
let active = 0;
const waiting: (() => void)[] = [];
async function loadIcon(path: string): Promise<string | null> {
  let pending = iconCache.get(path);
  if (!pending) {
    pending = (async () => {
      if (active >= 4) await new Promise<void>((resolve) => waiting.push(resolve));
      active += 1;
      try { return await api.appIcon(path); } catch { return null; } finally { active -= 1; waiting.shift()?.(); }
    })();
    iconCache.set(path, pending);
  }
  return pending;
}

/** App Uninstaller: one app (with its leftovers) per row; always moved to the Trash. */
export async function appsView(root: HTMLElement): Promise<void> {
  root.innerHTML = `<section>
    <header class="page-head">
      <div><h1>Apps</h1><p class="subtitle">Uninstall apps for good. You confirm every uninstall and choose whether to also delete each app's data (caches, settings, logs).</p></div>
      <div class="toolbar"><input id="filter" placeholder="Search apps" size="22"><button class="primary" id="scan">Find apps</button></div>
    </header>
    <p class="status" id="status"></p>
    <div id="results"></div>
  </section>`;
  const status = root.querySelector<HTMLElement>("#status")!;
  const results = root.querySelector<HTMLElement>("#results")!;
  const filter = root.querySelector<HTMLInputElement>("#filter")!;
  const scanButton = root.querySelector<HTMLButtonElement>("#scan")!;
  let activeScanId: string | undefined;
  let scan: Scan | undefined;

  const draw = () => {
    if (!scan) return;
    const term = filter.value.trim().toLowerCase();
    const apps = scan.items.filter((item) => item.ruleId === "app-uninstall" && item.label.toLowerCase().includes(term)).sort((a, b) => b.sizeBytes - a.sizeBytes);
    const orphans = scan.items.filter((item) => item.ruleId === "app-orphans" && item.label.toLowerCase().includes(term)).sort((a, b) => b.sizeBytes - a.sizeBytes);
    results.replaceChildren(section("Installed apps", apps, true), section("Files left by deleted apps", orphans, false));
  };
  const section = (title: string, items: ScanItem[], single: boolean) => {
    const action = el("button", "primary small", single ? "Uninstall…" : "Move to Trash"); action.type = "button"; action.disabled = true;
    const { card: box } = card(title, String(items.length), ...(items.length ? [action] : []));
    if (!items.length) { box.append(el("p", "empty", filter.value.trim() ? "No match for your search." : "Nothing found.")); return box; }
    const boxes: [HTMLInputElement, ScanItem][] = [];
    const list = el("div", "rows");
    for (const item of items) {
      const checkbox = el("input"); checkbox.type = "checkbox"; checkbox.disabled = !item.selectable;
      checkbox.onchange = () => { action.disabled = !boxes.some(([b]) => b.checked); };
      boxes.push([checkbox, item]);
      const leftovers = Math.max(0, item.details.length - 1);
      const meta = [single ? (leftovers ? `plus ${plural(leftovers, "related file")}` : "no related files") : "", item.guidance ?? ""].filter(Boolean).join(" · ");
      const icon = ruleIcon(item.ruleId);
      const running = item.guidance?.startsWith("Open now") ?? false;
      const blocked = !item.selectable;
      const trailing = el("span", "trailing");
      if (blocked) trailing.append(el("span", "pill warn", "Can't remove"));
      else if (running) trailing.append(el("span", "pill", "Open"));
      trailing.append(el("span", "item-size", bytes(item.sizeBytes)));
      const line = row("label", checkbox, item.label, meta, trailing, icon);
      if (blocked) line.classList.add("locked");
      list.append(line);
      if (single && item.details[0]) void loadIcon(item.details[0]).then((src) => { if (src) showImage(icon, src); });
    }
    box.append(list);
    action.onclick = async () => {
      const selected = boxes.filter(([checkbox]) => checkbox.checked).map(([, item]) => item);
      if (!selected.length || !scan) return;
      try {
        const run = await confirmCleanup(scan.id, selected, { allowPermanent: false, uninstall: single });
        if (!run || !scan) return;
        const removed = new Set(run.results.filter((r) => r.outcome === "succeeded").map((r) => r.itemId));
        // A partly failed uninstall keeps the app listed so the user can see it is still there.
        const failed = new Set(run.results.filter((r) => r.outcome === "skipped").map((r) => r.itemId));
        scan = { ...scan, items: scan.items.filter((item) => !removed.has(item.id) || failed.has(item.id)) };
        draw();
        const summary = runSummary(run, single ? "uninstalling" : "removing");
        setStatus(status, `Done. ${summary.text}`);
        toast(summary.text, summary.ok ? "ok" : "warn");
      } catch (error) { setStatus(status, String(error)); toast(String(error), "error"); }
    };
    return box;
  };

  unlisten?.();
  unlisten = await listen<{ scanId: string }>("scan://finished", async ({ payload }) => {
    if (payload.scanId !== activeScanId) return;
    activeScanId = undefined; scanButton.disabled = false;
    try { scan = await api.getScan(payload.scanId); setStatus(status, `Found ${plural(scan.items.filter((i) => i.ruleId === "app-uninstall").length, "app")}. Tick the ones you want to remove.`); draw(); }
    catch (error) { setStatus(status, String(error)); }
  });
  filter.oninput = draw;
  scanButton.onclick = async () => {
    scanButton.disabled = true; setStatus(status, "Looking for apps… Nothing is changed during a scan.", true);
    try { activeScanId = (await api.startAppScan()).scanId; }
    catch (error) { setStatus(status, String(error)); scanButton.disabled = false; }
  };
}
