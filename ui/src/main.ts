import { features } from "./features/registry";
import "./styles.css";

const app = document.querySelector<HTMLElement>("#app");
if (!app) throw new Error("Missing application root");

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

for (const feature of features) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "nav-item";
  // Icons are static markup owned by this repo, never user data.
  button.innerHTML = feature.icon;
  button.append(feature.label);
  button.onclick = async () => {
    sidebar.querySelectorAll(".nav-item").forEach((entry) => entry.classList.remove("active"));
    button.classList.add("active");
    await feature.mount(content);
  };
  sidebar.append(button);
}
const foot = document.createElement("div");
foot.className = "sidebar-foot";
foot.textContent = "Read-only scans · Trash by default";
sidebar.append(foot);
sidebar.querySelector<HTMLButtonElement>(".nav-item")?.click();
