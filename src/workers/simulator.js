// Runs the season simulation off the main thread, so the page stays responsive.
import { decodeSeason, simulate, SIM_SEASONS } from '../services/simulate.js';

async function season(base, code) {
  const res = await fetch(base + code + '.json');
  if (!res.ok) throw new Error('Could not load season data (HTTP ' + res.status + ').');
  return res.json();
}

self.onmessage = async ({ data }) => {
  try {
    const { base, seasons, leagues, keys, start, refill, from } = data;
    // The season before the first played one trains the models and is never bet on.
    const needed = new Set(seasons.flatMap(s => [SIM_SEASONS[SIM_SEASONS.indexOf(s) - 1], s]));
    const files = await Promise.all([...needed].map(code => season(base, code)));
    const run = simulate({ games: files.flatMap(f => decodeSeason(f, leagues)), seasons, keys, start, refill, from });
    let step = run.next();
    while (!step.done) { self.postMessage({ progress: step.value }); step = run.next(); }
    self.postMessage({ report: step.value });
  } catch (error) { self.postMessage({ error: error.message }); }
};
