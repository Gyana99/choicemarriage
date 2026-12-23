/**
 * How a dropdown was opened, so its search box is focused only when that helps:
 *
 *   mouse / keyboard  focus the search box at once (type to filter, as before)
 *   touch / pen       do NOT focus it: on phones and tablets focusing an input opens the on-screen
 *                     keyboard, which hides most of the options. The member scrolls and taps an
 *                     option, or taps the search box to type.
 *
 * Decided by the pointer that opened the dropdown (PointerEvent.pointerType), not by the device,
 * so a touch-screen laptop used with a mouse keeps the desktop behaviour. Browsers without pointer
 * events fall back to the primary input type of the device.
 */
export function isTouchPointer(event: Event | null | undefined): boolean {
  const type = event && (event as PointerEvent).pointerType;
  if (type) return type === 'touch' || type === 'pen';
  return primaryInputIsTouch();
}

/** The device's main input is a finger (phones, tablets): no hover, coarse pointer. */
export function primaryInputIsTouch(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(hover: none) and (pointer: coarse)').matches;
}
