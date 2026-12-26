/**
 * Scrolls the nearest box that scrolls, and only that one, until the element
 * is in sight. `scrollIntoView` would also move every box around it, the page
 * of the host included, and a box that hides its overflow with it. The room
 * left above and below is the element's own scroll margin. A person who asked
 * for less motion gets it at once. While it scrolls, the box carries
 * `data-sm-led`.
 */
export function bringIntoSight(element: Element | null | undefined): void {
  let box = element?.parentElement;
  while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
  if (!element || !box) return;
  const style = getComputedStyle(element);
  const outer = box.getBoundingClientRect();
  const inner = element.getBoundingClientRect();
  const above = inner.top - outer.top - (Number.parseFloat(style.scrollMarginTop) || 0);
  const below = inner.bottom - outer.bottom + (Number.parseFloat(style.scrollMarginBottom) || 0);
  const by = above < 0 ? above : below > 0 ? Math.min(below, above) : 0;
  const calm = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (by === 0) return;
  // The mark tells the rest of the screen that this scroll was not made by hand. It goes when the scroll has ended.
  const led = box;
  const done = () => led.removeAttribute('data-sm-led');
  led.setAttribute('data-sm-led', '');
  led.addEventListener('scrollend', done, { once: true });
  setTimeout(done, 1200);
  led.scrollTo({ top: led.scrollTop + by, behavior: calm ? 'auto' : 'smooth' });
}
