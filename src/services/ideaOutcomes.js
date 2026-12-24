// What became of the ideas on the night school's list, after the 30-day test (Dec 2026). Keyed by the idea's words.
export const IDEA_OUTCOMES = {
  'change the speed my ratings move at from 20 to 10': { status: 'done', text: 'Switched on 22 Dec. On 14 simulated seasons Elo still loses, a little less: expected -12.0% instead of -12.6%.' },
  'set my low-score correction again from these counts': { status: 'tried', text: 'Tried and left off. Refitted, the correction moved between -0.01 and -0.07 from season to season, around the -0.06 already used, and the simulated seasons came out no better.' },
  'check that my home advantage only looks at recent seasons': { status: 'done', text: 'Checked: it already does. The goal model weighs every game by its age (half the weight every 180 days) and looks back about 13 months.' },
  'the Romanian league file from football-data.co.uk': { status: 'done', text: 'Switched on 22 Dec. The models now know Liga 1 (ESPN has none), so TESTER01 and copied tickets get model chances there instead of a fixed guess.' },
  'StatsBomb open data': { status: 'no', text: 'Not used. It holds selected old competitions, not the current seasons the AIs bet on.' },
  'API-Football, for injuries': { status: 'done', text: 'Switched on 22 Dec with your free key. A check on 24 Dec showed the free plan only covers the 2022 to 2024 seasons, so it finds almost no injuries for today\'s games. It stays on, at 4 requests a day; a paid plan would be needed for it to really work.' },
};
