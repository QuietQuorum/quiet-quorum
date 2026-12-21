// Which AIs play in the second division (league.js). Their wallets and tickets show only on the fun page.
import { AIS } from './aiCatalog.js';

export function secondDivision(account) {
  const divisions = account?.league?.started ? account.league.divisions || {} : {};
  // AIs that join straight in the second division belong there even before the league starts.
  const joining = Object.keys(AIS).filter(key => AIS[key].secondDivision && !divisions[key]);
  return new Set([...Object.keys(divisions).filter(key => divisions[key] === 2), ...joining]);
}
