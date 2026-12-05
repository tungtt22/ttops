import type { Feature } from "./features/registry";

/**
 * Sidebar + one panel per feature. A feature is mounted the first time its tab
 * is opened and afterwards only shown or hidden, so scan results, selections and
 * running scans survive switching tabs.
 */
export async function createShell(app: HTMLElement, features: Feature[]): Promise<void> {
  const sidebar = document.createElement("nav");
  sidebar.className = "sidebar";
  const brand = document.createElement("div");
  brand.className = "brand";
  const mark = document.createElement("span");
  mark.className = "brand-mark";
  brand.append(mark, "TTops");
  sidebar.append(brand);
  const content = document.createElement("main");
  content.className = "content";
  app.replaceChildren(sidebar, content);

  const panels = new Map<string, HTMLElement>();
  const show = async (feature: Feature, button: HTMLButtonElement) => {
    sidebar.querySelectorAll(".nav-item").forEach((entry) => entry.classList.remove("active"));
    button.classList.add("active");
    let panel = panels.get(feature.id);
    const first = !panel;
    if (!panel) {
      panel = document.createElement("div");
      panel.dataset.feature = feature.id;
      panels.set(feature.id, panel);
      content.append(panel);
    }
    panels.forEach((other, id) => { other.hidden = id !== feature.id; });
    if (first) await feature.mount(panel);
  };

  for (const feature of features) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "nav-item";
    // Icons are static markup owned by this repo, never user data.
    button.innerHTML = feature.icon;
    button.append(feature.label);
    button.onclick = () => void show(feature, button);
    sidebar.append(button);
  }
  const foot = document.createElement("div");
  foot.className = "sidebar-foot";
  foot.textContent = "Read-only scans · you confirm every removal";
  sidebar.append(foot);

  const first = sidebar.querySelector<HTMLButtonElement>(".nav-item");
  if (first && features[0]) await show(features[0], first);
}
