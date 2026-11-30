/**
 * Syncs ARIA `aria-invalid` and fallback `.user-invalid-fallback` classes
 * with native `:user-invalid` validation states after user interaction.
 */
export function initFormAriaSync(): () => void {
  const supportsUserInvalid =
    typeof CSS !== "undefined" && CSS.supports("selector(:user-invalid)");
  const dirtyState = new WeakMap<
    HTMLElement,
    { hasInteracted: boolean; hasBlurred: boolean }
  >();

  const isField = (
    el: EventTarget | null,
  ): el is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
    el instanceof HTMLElement && el.matches("input, select, textarea");

  const syncField = (
    el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
  ) => {
    if (supportsUserInvalid) {
      const invalid = el.matches(":user-invalid");
      el.setAttribute("aria-invalid", invalid ? "true" : "false");
      return;
    }
    const valid = el.validity.valid;
    el.classList.toggle("user-invalid-fallback", !valid);
    el.setAttribute("aria-invalid", valid ? "false" : "true");
  };

  const onBlur = (e: Event) => {
    if (!isField(e.target)) return;
    if (!supportsUserInvalid) {
      const state = dirtyState.get(e.target) || {
        hasInteracted: false,
        hasBlurred: false,
      };
      state.hasBlurred = true;
      dirtyState.set(e.target, state);
      if (state.hasInteracted) syncField(e.target);
    } else {
      syncField(e.target);
    }
  };

  const onInput = (e: Event) => {
    if (!isField(e.target)) return;
    if (!supportsUserInvalid) {
      const state = dirtyState.get(e.target) || {
        hasInteracted: false,
        hasBlurred: false,
      };
      state.hasInteracted = true;
      dirtyState.set(e.target, state);
      if (state.hasBlurred) syncField(e.target);
    } else if (e.target.hasAttribute("aria-invalid")) {
      syncField(e.target);
    }
  };

  const onInvalid = (e: Event) => {
    if (!isField(e.target)) return;
    dirtyState.set(e.target, { hasInteracted: true, hasBlurred: true });
    syncField(e.target);
  };

  document.addEventListener("blur", onBlur, true);
  document.addEventListener("input", onInput, true);
  document.addEventListener("change", onBlur, true);
  document.addEventListener("invalid", onInvalid, true);

  return () => {
    document.removeEventListener("blur", onBlur, true);
    document.removeEventListener("input", onInput, true);
    document.removeEventListener("change", onBlur, true);
    document.removeEventListener("invalid", onInvalid, true);
  };
}
