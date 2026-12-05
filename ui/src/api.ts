import { invoke } from "@tauri-apps/api/core";

export type Category = "A" | "B" | "C";
// Wire values match the Rust serde names (pinned by crates/ttops-core/tests/audit.rs).
export type Action = "trash" | "permanent";
export interface ScanItem { id: string; ruleId: string; category: Category; label: string; sizeBytes: number; selectable: boolean; preselected: boolean; permanentOnly: boolean; guidance?: string; projectPath?: string; projectAgeDays?: number; duplicateGroup?: string; idleDays?: number; details: string[]; }
export interface Settings { projectRoots: string[]; largeFileThresholdBytes: number; reviewRoots: string[]; duplicateMinBytes: number; }
export type StartupScope = "userAgent" | "systemAgent" | "systemDaemon";
export interface StartupItem { label: string; plist: string; program?: string; scope: StartupScope; enabled: boolean; editable: boolean; }
export interface Scan { id: string; status: "running" | "complete" | "cancelled" | "failed"; items: ScanItem[]; unscanned: { path: string; reason: string }[]; }
export interface ScanStarted { scanId: string; }
export interface Volume { totalBytes: number; usedBytes: number; freeBytes: number; }
export interface PreviewItem { itemId: string; label: string; sizeBytes: number; action: Action; details: string[]; }
export type RefusalReason = "protected" | "notSelectable" | "unknown" | "keepOneCopy" | "appNotRemovable";
export interface Preview { id: string; totalBytes: number; requiresIrreversibleAck: boolean; items: PreviewItem[]; refused: { itemId: string; reason: RefusalReason | string }[]; }
export interface CleanupResult { itemId: string; label: string; sizeBytes: number; outcome: "succeeded" | "skipped"; reason?: string; message?: string; }
export interface CleanupRun { id: string; freedBytes: number; results: CleanupResult[]; }
export interface CleanupProgress { runId: string; done: number; total: number; current: CleanupResult; }
export const api = {
  volume: () => invoke<Volume>("get_volume_summary"),
  getSettings: () => invoke<Settings>("get_settings"),
  suggestedFolders: () => invoke<{ projectRoots: string[]; reviewRoots: string[] }>("suggested_folders"),
  pickFolder: (prompt: string) => invoke<string | null>("pick_folder", { prompt }),
  setSettings: (settings: Settings) => invoke<Settings>("set_settings", { settings }),
  startScan: () => invoke<ScanStarted>("start_scan"),
  startAppScan: () => invoke<ScanStarted>("start_app_scan"),
  appIcon: (path: string) => invoke<string | null>("get_app_icon", { path }),
  startupItems: () => invoke<StartupItem[]>("list_startup_items"),
  setStartupEnabled: (label: string, enabled: boolean, acknowledged: boolean) => invoke<StartupItem>("set_startup_item_enabled", { label, enabled, acknowledged }),
  cancelScan: (scanId: string) => invoke<void>("cancel_scan", { scanId }),
  getScan: (scanId: string) => invoke<Scan>("get_scan", { scanId }),
  preview: (scanId: string, itemIds: string[], permanent: boolean, removeAppData = false, quitRunning = false) => invoke<Preview>("preview_cleanup", { scanId, itemIds, permanent, removeAppData, quitRunning }),
  run: (previewId: string, acknowledgeIrreversible: boolean) => invoke<CleanupRun>("run_cleanup", { previewId, acknowledgeIrreversible }),
};
const UNITS = ["KB", "MB", "GB", "TB", "PB"];

/** Decimal units like Finder ("49 GB"); 3 significant digits. Locale compact notation is avoided
 *  because it produces suffixes such as "49bnB". */
export const bytes = (value: number): string => {
  if (!Number.isFinite(value) || value < 1000) return `${Math.max(0, Math.round(value || 0))} bytes`;
  let scaled = value;
  let unit = -1;
  while (scaled >= 1000 && unit < UNITS.length - 1) { scaled /= 1000; unit += 1; }
  const rounded = Number(scaled.toPrecision(3));
  if (rounded >= 1000 && unit < UNITS.length - 1) { scaled = rounded / 1000; unit += 1; }
  return `${Number((rounded >= 1000 ? scaled : rounded).toPrecision(3))} ${UNITS[unit]}`;
};
