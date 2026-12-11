// Which AIs play in the second division (league.js). Their wallets and tickets show only on the fun page.
export function secondDivision(account) {
  const league = account?.league;
  if (!league?.started) return new Set();
  return new Set(Object.entries(league.divisions || {}).filter(([, d]) => d === 2).map(([key]) => key));
}
