/** Item icons: static SVG markup owned by this repo (never user data). */
const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

interface Glyph { svg: string; tone: string; }

const G = {
  browser: { tone: "blue", svg: svg('<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18"/>') },
  package: { tone: "orange", svg: svg('<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5"/><path d="M12 13v8"/>') },
  brew: { tone: "amber", svg: svg('<path d="M6 8h10v9a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3z"/><path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M8 4c0 1 1 1 1 2M12 3c0 1 1 1 1 2"/>') },
  container: { tone: "cyan", svg: svg('<rect x="3" y="9" width="18" height="11" rx="2"/><path d="M7 9V5h10v4"/><path d="M8 13v3M12 13v3M16 13v3"/>') },
  trash: { tone: "red", svg: svg('<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/>') },
  logs: { tone: "gray", svg: svg('<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/><path d="M9 12h6M9 16h6"/>') },
  build: { tone: "indigo", svg: svg('<path d="M14 6l4 4"/><path d="M3 21l9-9"/><path d="M12.5 5.5l2-2 6 6-2 2z"/>') },
  update: { tone: "teal", svg: svg('<path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/>') },
  ai: { tone: "violet", svg: svg('<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M10 10h4v4h-4z"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>') },
  chat: { tone: "green", svg: svg('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>') },
  file: { tone: "pink", svg: svg('<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/><path d="M12 11v6M9.5 14.5L12 17l2.5-2.5"/>') },
  duplicate: { tone: "pink", svg: svg('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>') },
  phone: { tone: "blue", svg: svg('<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>') },
  app: { tone: "blue", svg: svg('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>') },
  leftover: { tone: "gray", svg: svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M10 13h4"/>') },
  power: { tone: "green", svg: svg('<path d="M12 3v9"/><path d="M18.4 6.6a9 9 0 1 1-12.8 0"/>') },
  cache: { tone: "gray", svg: svg('<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6"/>') },
} satisfies Record<string, Glyph>;

const BY_RULE: Record<string, Glyph> = {
  "browser-caches": G.browser,
  "app-updater-caches": G.update,
  "homebrew-cache": G.brew, "brew-cleanup": G.brew, "brew-autoremove": G.brew,
  "container-build-cache": G.container, "container-unused-images": G.container, "container-dangling-images": G.container,
  "container-stopped": G.container, "container-volumes": G.container,
  trash: G.trash,
  "user-logs": G.logs,
  "xcode-derived-data": G.build, "xcode-device-support": G.build, "xcode-archives": G.build, "project-build-outputs": G.build,
  "local-model-stores": G.ai,
  "chat-app-media": G.chat,
  "large-files": G.file,
  "duplicate-files": G.duplicate,
  "ios-backups": G.phone,
  "app-uninstall": G.app,
  "app-orphans": G.leftover,
};

/** Package-manager caches share one glyph. */
const PACKAGE_RULE = /^(npm|pip|uv|poetry|yarn|pnpm|bun|gradle|maven|cargo|go|cocoapods|composer|swiftpm|nuget)-/;

function glyphFor(ruleId: string): Glyph {
  return BY_RULE[ruleId] ?? (PACKAGE_RULE.test(ruleId) ? G.package : G.cache);
}

function tile(glyph: Glyph): HTMLElement {
  const node = document.createElement("span");
  node.className = `icon tone-${glyph.tone}`;
  node.innerHTML = glyph.svg;
  return node;
}

export const ruleIcon = (ruleId: string): HTMLElement => tile(glyphFor(ruleId));

/** Replaces a tile's glyph with a real image (a `data:` URL from the backend). */
export function showImage(node: HTMLElement, src: string): void {
  const img = document.createElement("img");
  img.src = src;
  img.alt = "";
  node.className = "icon app-image";
  node.replaceChildren(img);
}
export const startupIcon = (): HTMLElement => tile(G.power);
