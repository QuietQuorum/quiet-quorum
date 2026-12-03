// Small motion helpers shared by the interface. Everything here does nothing
// when the person asked for reduced motion.

export const reduced = () => typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Quick, interruptible springs: a new target redirects the motion instead of restarting it. */
export const SPRING = { type: 'spring', stiffness: 520, damping: 34, mass: 0.8 };
export const SOFT_SPRING = { type: 'spring', stiffness: 420, damping: 24, mass: 0.7 };

/* --------------------------------------------------- origin awareness --- */

let point = null;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', e => { point = { x: e.clientX, y: e.clientY, at: Date.now() }; }, { capture: true, passive: true });
  // With the keyboard, things grow from the focused control instead.
  window.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const r = document.activeElement?.getBoundingClientRect?.();
    if (r && r.width && r.width < window.innerWidth * 0.9) point = { x: r.left + r.width / 2, y: r.top + r.height / 2, at: Date.now() };
  }, { capture: true, passive: true });
}

/** Where the last tap, click or key press happened, or null when it was long ago. */
export const lastPoint = () => point && Date.now() - point.at < 1500 ? point : null;

/** Makes an element grow out of the last tap (its layout position ignores transforms in progress). */
export function growFromPoint(node) {
  const p = lastPoint();
  if (!node || !p) return;
  let left = 0, top = 0;
  for (let n = node; n; n = n.offsetParent) { left += n.offsetLeft; top += n.offsetTop; }
  node.style.transformOrigin = (p.x - left).toFixed(0) + 'px ' + (p.y - top).toFixed(0) + 'px';
}

/* ----------------------------------------------------- frequency of use --- */

// Pages already opened in this visit show their content at once, without entrances.
const seen = new Set();
const section = pathname => '/' + (pathname.split('/')[1] || '');
export const markSeen = pathname => seen.add(section(pathname));
export const wasSeen = pathname => seen.has(section(pathname));
/** The current route, with the hash router online and the browser router locally. */
export const currentPath = () => (window.location.hash.startsWith('#/') ? window.location.hash.slice(1).split('?')[0] : window.location.pathname);

/* ---------------------------------------------------- moments of motion --- */

/** A small wind-up before something starts. */
export function windUp(node) {
  if (reduced() || !node?.animate) return;
  node.animate([{ transform: 'scale(1)' }, { transform: 'scale(.94,.97)', offset: 0.4 }, { transform: 'scale(1.03,1.02)', offset: 0.75 }, { transform: 'scale(1)' }],
    { duration: 240, easing: 'ease-in-out' });
}

/** One clear pop for the number that matters. */
export function pop(node) {
  if (reduced() || !node?.animate) return;
  node.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.16)', offset: 0.45 }, { transform: 'scale(.98)', offset: 0.75 }, { transform: 'scale(1)' }],
    { duration: 290, easing: 'cubic-bezier(.2,.8,.2,1)' });
}

/** A copy of the tapped price flies to the bet slip along an arc (above open dialogs). */
export function flyToSlip(text) {
  const p = lastPoint();
  if (reduced() || !p || !HTMLElement.prototype.showPopover) return;
  const chip = document.createElement('span');
  chip.className = 'fly-chip';
  chip.textContent = text;
  chip.setAttribute('aria-hidden', 'true');
  chip.popover = 'manual';
  document.body.append(chip);
  // After the slip has opened, so the chip is drawn above it.
  requestAnimationFrame(() => {
    if (!chip.isConnected) return;
    try { chip.showPopover(); } catch { chip.remove(); return; }
    const end = { x: window.innerWidth - Math.min(384, window.innerWidth) + 60, y: 120 };
    const bend = { x: (p.x + end.x) / 2, y: Math.max(12, Math.min(p.y, end.y) - 110) };
    const frames = Array.from({ length: 13 }, (_, i) => {
      const t = i / 12, u = 1 - t;
      const x = u * u * p.x + 2 * u * t * bend.x + t * t * end.x, y = u * u * p.y + 2 * u * t * bend.y + t * t * end.y;
      return { transform: `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%) scale(${(1.1 - 0.35 * t).toFixed(2)})`, opacity: t < 0.8 ? 1 : 1 - (t - 0.8) * 5 };
    });
    chip.animate(frames, { duration: 290, easing: 'cubic-bezier(.45,.05,.4,1)', fill: 'forwards' }).finished.finally(() => chip.remove());
  });
  setTimeout(() => chip.remove(), 1000);
}
