/** Small DOM helpers. All text goes through `textContent`, never HTML. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Card with a header (title + optional badge + optional trailing controls). */
export function card(title: string, badge?: string, ...trailing: Node[]): { card: HTMLElement; head: HTMLElement } {
  const section = el("section", "card");
  const head = el("div", "card-head");
  head.append(el("h2", undefined, title));
  if (badge !== undefined) head.append(el("span", "badge", badge));
  head.append(el("span", "spacer"), ...trailing);
  section.append(head);
  return { card: section, head };
}

/** One list row: leading control, title + meta, trailing size or control. */
export function row(tag: "label" | "div", lead: Node | undefined, title: string, meta: string, trailing?: Node | string, icon?: Node): HTMLElement {
  const node = el(tag, "item");
  if (lead) node.append(lead);
  if (icon) node.append(icon);
  const main = el("div", "item-main");
  main.append(el("div", "item-title", title));
  if (meta) main.append(el("div", "item-meta", meta));
  main.title = meta ? `${title}\n${meta}` : title;
  node.append(main);
  if (trailing !== undefined) node.append(typeof trailing === "string" ? el("span", "item-size", trailing) : trailing);
  return node;
}

/** "1 file", "3 files". */
export const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;

export function setStatus(status: Element, text: string, busy = false): void {
  status.textContent = text;
  status.classList.toggle("busy", busy);
}

/** A notification in the corner that stays visible wherever the page is scrolled. */
export function toast(text: string, kind: "ok" | "warn" | "error" = "ok"): void {
  let stack = document.querySelector<HTMLElement>(".toasts");
  if (!stack) { stack = el("div", "toasts"); stack.setAttribute("role", "status"); document.body.append(stack); }
  const note = el("div", `toast ${kind}`);
  note.append(el("strong", undefined, kind === "ok" ? "Done" : kind === "warn" ? "Done, with problems" : "Something went wrong"), el("p", undefined, text));
  const close = el("button", "toast-close", "✕"); close.type = "button"; close.title = "Dismiss";
  close.onclick = () => note.remove();
  note.append(close);
  stack.append(note);
  setTimeout(() => note.remove(), kind === "ok" ? 10_000 : 30_000);
}
