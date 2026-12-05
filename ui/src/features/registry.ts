import { appsView } from "./apps/view";
import { startupView } from "./startup/view";
import { storageView } from "./storage/view";

export interface Feature { id: string; label: string; icon: string; mount: (root: HTMLElement) => void | Promise<void>; }

const svg = (path: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const ICONS = {
  storage: svg('<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>'),
  apps: svg('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'),
  startup: svg('<path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.8 0"/>'),
  history: svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>'),
};

const historyView = (root: HTMLElement) => {
  root.innerHTML = `<section><header class="page-head"><div><h1>History</h1><p class="subtitle">Past cleanup runs.</p></div></header><div class="card"><p class="empty">Cleanup history will appear here after the first completed run.</p></div></section>`;
};

export const features: Feature[] = [
  { id: "storage", label: "Storage", icon: ICONS.storage, mount: storageView },
  { id: "apps", label: "Apps", icon: ICONS.apps, mount: appsView },
  { id: "startup", label: "Startup", icon: ICONS.startup, mount: startupView },
  { id: "history", label: "History", icon: ICONS.history, mount: historyView },
];
