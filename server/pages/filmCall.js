// Starts the film maker (.github/workflows/council-film.yml) as soon as a council film is due.
// GitHub's own timer skips most of its turns, so a finished week could wait many hours for its film.
// Called at the start of a pass with the council data the LAST pass published, so the film maker
// is sure to find the same data. Its timer stays as a safety net.
import { filmDue } from '../../film/script.js';

const WORKFLOW = 'council-film.yml';
const REST = 2 * 3600000;   // never asked twice within this time: a film takes 15 minutes, and a failing one must not loop

/** Returns what was asked for ({week, cut}) or null. Throws nothing: a film is never worth a failed pass. */
export async function callFilmMaker(data, { repo, token, now = Date.now(), get = fetch } = {}) {
  if (!data || !repo || !token) return null;
  const api = (path, options = {}) => get('https://api.github.com/repos/' + repo + path, { ...options, signal: AbortSignal.timeout(15000),
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', ...options.headers } });
  try {
    const list = await api('/contents/films.json?ref=council-film', { headers: { Accept: 'application/vnd.github.raw+json' } });
    if (!list.ok && list.status !== 404) return null;
    const due = filmDue(data, list.ok ? (await list.json()).films || [] : []);
    if (!due) return null;
    const runs = await api('/actions/workflows/' + WORKFLOW + '/runs?per_page=10');
    if (!runs.ok) return null;
    const recent = (await runs.json()).workflow_runs || [];
    if (recent.some(r => r.status !== 'completed' || r.event === 'workflow_dispatch' && now - Date.parse(r.created_at) < REST)) return null;
    const asked = await api('/actions/workflows/' + WORKFLOW + '/dispatches', { method: 'POST', body: JSON.stringify({ ref: 'main' }) });
    if (!asked.ok) { console.log('::warning::The film maker could not be started (' + asked.status + '); its timer will.'); return null; }
    return due;
  } catch (error) { console.log('::warning::Film check skipped: ' + error.message); return null; }
}
