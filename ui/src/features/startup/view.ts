import { api, type StartupItem, type StartupScope } from "../../api";
import { startupIcon } from "../../icons";
import { card, el, row, setStatus } from "../../ui";

const SCOPES: Record<StartupScope, string> = { userAgent: "Your background items", systemAgent: "System background items (view only)", systemDaemon: "System services (view only)" };

/** Startup items: user LaunchAgents can be disabled or enabled after confirmation. */
export async function startupView(root: HTMLElement): Promise<void> {
  root.innerHTML = `<section>
    <header class="page-head">
      <div><h1>Startup</h1><p class="subtitle">Programs that start in the background when you log in. You can turn off your own items; this takes effect the next time you log in, and you can turn them back on at any time. Apps you added yourself are under System Settings → General → Login Items.</p></div>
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
      const { card: box } = card(SCOPES[scope], `${enabled} of ${list.length} on`);
      if (!list.length) { box.append(el("p", "empty", "None.")); return box; }
      const rows = el("div", "rows");
      for (const item of list) {
        const dot = el("span", item.enabled ? "dot on" : "dot");
        dot.title = item.enabled ? "Enabled" : "Disabled";
        let trailing: Node | string = item.enabled ? "On" : "Off";
        if (item.editable) {
          const toggle = el("button", "small", item.enabled ? "Turn off" : "Turn on"); toggle.type = "button";
          toggle.onclick = async () => {
            const verb = item.enabled ? "off" : "on";
            if (!window.confirm(`Turn ${verb} "${item.label}" at login? You can change this back at any time.`)) return;
            try { await api.setStartupEnabled(item.label, !item.enabled, true); setStatus(status, `"${item.label}" is now turned ${verb}. This applies the next time you log in.`); await refresh(); }
            catch (error) { setStatus(status, String(error)); }
          };
          trailing = toggle;
        }
        rows.append(row("div", dot, item.label, item.program ?? "", trailing, startupIcon()));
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
