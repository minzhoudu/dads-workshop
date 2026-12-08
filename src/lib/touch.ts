/**
 * Lets a canvas share touch with the page, like an embedded map: one finger scrolls the page and
 * two fingers belong to the canvas (the browser is kept from panning or zooming the page with
 * them). Returns a cleanup function.
 */
export function shareTouchWithPage(el: HTMLElement): () => void {
  el.style.touchAction = "pan-x pan-y";
  const onTouch = (e: TouchEvent) => {
    if (e.touches.length >= 2) e.preventDefault();
  };
  el.addEventListener("touchstart", onTouch, { passive: false });
  el.addEventListener("touchmove", onTouch, { passive: false });
  return () => {
    el.removeEventListener("touchstart", onTouch);
    el.removeEventListener("touchmove", onTouch);
  };
}
