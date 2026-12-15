/** Whether text is typed into this element, so plain keys and Ctrl+C, V, Z belong to it and not to the drawing. */
export function isTextField(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el?.tagName) return false;
  if (el.tagName === "TEXTAREA" || el.isContentEditable) return true;
  return el.tagName === "INPUT" && !["checkbox", "radio", "range", "button", "color", "file"].includes((el as HTMLInputElement).type);
}
