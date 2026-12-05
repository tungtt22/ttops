import { features } from "./features/registry";
import { createShell } from "./shell";
import "./styles.css";

const app = document.querySelector<HTMLElement>("#app");
if (!app) throw new Error("Missing application root");
void createShell(app, features);
