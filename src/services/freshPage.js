// A tab that stays open keeps running the code it was opened with, also after a new version is online. This notices it.
import { STATIC } from './api';
import { KEY_STORE } from './vault';

const TRIED = 'abm-new-version';
/** The page's own script, e.g. "index-B7PZmtM6.js": its name changes with every version. */
export const scriptIn = html => html.match(/assets\/(index-[\w-]+\.js)/)?.[1] || null;

/** The name of the version online when this tab runs another one, else null. */
export async function newerVersion() {
  const mine = STATIC && scriptIn([...document.scripts].map(s => s.src).join(' '));
  if (!mine) return null;
  try {
    const response = await fetch('./index.html?t=' + Date.now(), { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    const online = response.ok && scriptIn(await response.text());
    return online && online !== mine ? online : null;
  } catch { return null; }
}

/** May the page reload on its own? Once per version, only when no password is asked again and nothing half done gets lost. */
export function mayReload(version, busy) {
  try {
    if (busy || !sessionStorage.getItem(KEY_STORE) || sessionStorage.getItem(TRIED) === version) return false;
    if ([...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]),textarea')].some(f => f.value) || document.querySelector('dialog[open]')) return false;
    sessionStorage.setItem(TRIED, version);
    return true;
  } catch { return false; }
}
