import { api, type StartupItem, type StartupScope } from "../../api";
import { card, el, row, setStatus } from "../../ui";

const SCOPES: Record<StartupScope, string> = { userAgent: "Your launch agents", systemAgent: "System launch agents (read-only)", systemDaemon: "System daemons (read-only)" };

/** Startup items: user LaunchAgents can be disabled or enabled after confirmation. */
export async function startupView(root: HTMLElement): Promise<void> {
  root.innerHTML = `<section>
    <header class="page-head">
      <div><h1>Startup</h1><p class="subtitle">Background items that start when you log in. Disabling your own items is reversible and takes effect at next login. Login items added by apps are managed in System Settings → General → Login Items.</p></div>
    </header>
    <p class="status" id="status"></p>
    <div id="results"></div>
  </section>`;
  const status = root.querySelector<HTMLElement>("#status")!;
  const results = root.querySelector<HTMLElement>("#results")!;
  const draw = (items: StartupItem[]) => {
    results.replaceChildren(...(Object.keys(SCOPES) as StartupScope[]).map((scope) => {
      const list = items.filter((item) => item.scope === scope);
      const enabled = list.filter((item) => item.enabled).length;
      const { card: box } = card(SCOPES[scope], `${enabled}/${list.length} on`);
      if (!list.length) { box.append(el("p", "empty", "Nothing here.")); return box; }
      const rows = el("div", "rows");
      for (const item of list) {
        const dot = el("span", item.enabled ? "dot on" : "dot");
        dot.title = item.enabled ? "Enabled" : "Disabled";
        let trailing: Node | string = item.enabled ? "On" : "Off";
        if (item.editable) {
          const toggle = el("button", "small", item.enabled ? "Disable" : "Enable"); toggle.type = "button";
          toggle.onclick = async () => {
            const verb = item.enabled ? "disable" : "enable";
            if (!window.confirm(`${verb[0].toUpperCase()}${verb.slice(1)} "${item.label}"? You can change this back at any time.`)) return;
            try { await api.setStartupEnabled(item.label, !item.enabled, true); setStatus(status, `${item.label}: ${verb}d.`); await refresh(); }
            catch (error) { setStatus(status, String(error)); }
          };
          trailing = toggle;
        }
        rows.append(row("div", dot, item.label, item.program ?? "", trailing));
      }
      box.append(rows);
      return box;
    }));
  };
  const refresh = async () => {
    try { draw(await api.startupItems()); } catch (error) { setStatus(status, String(error)); }
  };
  await refresh();
}
