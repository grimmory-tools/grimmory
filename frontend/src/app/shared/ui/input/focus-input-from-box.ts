export function focusInputFromBox(event: MouseEvent, input: HTMLInputElement): void {
  if (event.target instanceof Element && event.target.closest('input, button, a')) return;
  event.preventDefault();
  input.focus();
}
