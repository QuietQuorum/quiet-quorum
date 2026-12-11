import React, { useMemo } from 'react';
import { AIS } from '../../services/aiCatalog';
import { breed, describe, GENES, NURSERY, TRAITS } from '../../../server/nursery.js';
import { table } from '../../../server/league.js';

// The nursery: once a month a new AI is born from that month's winners (server/nursery.js).
const name = key => AIS[key]?.name || key;
const money = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2);
const day = iso => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

export default function Nursery({ account }) {
  const born = account.nursery?.born || [];
  const traits = key => TRAITS[key] || born.find(b => b.key === key)?.genome;
  // Who would be a parent if the month ended now, and what their child could look like.
  const preview = useMemo(() => {
    const rows = [...table(account, 1), ...table(account, 2)];
    const winners = rows.filter(r => r.profit > 0 && r.settled >= NURSERY.minSettled && traits(r.key)).sort((a, b) => b.profit - a.profit).slice(0, NURSERY.parents);
    if (!winners.length) return null;
    return { winners, child: breed(winners.map(w => ({ key: w.key, weight: w.profit, genome: traits(w.key) })), 'preview:' + winners.map(w => w.key).join(',')) };
  }, [account]); // eslint-disable-line react-hooks/exhaustive-deps
  const season = Object.fromEntries([...table(account, 1), ...table(account, 2)].map(r => [r.key, r]));
  return <div className="nursery">
    <section><h2>The nursery</h2>
      <p>Once a month, at the end of each league season (and once on 19 December, from the test), a new AI is born from the AIs that won. Every AI’s way of betting is boiled down to four groups of traits: how it picks, which prices it takes, how it builds a ticket and how much it stakes. The newborn takes each group from one of the winners (the bigger the profit, the likelier), with a small random twist, and starts in the second division with 200 RON.</p>
      <p className="muted">Honest note: one month of results is mostly luck, so a newborn is an experiment, not a better AI. At most {NURSERY.maxAlive} newborns live at once; when a seventh arrives, the weakest one retires.</p></section>
    {born.length > 0 && <section><h3 className="lb-sub">Born so far</h3><div className="nb-grid">{born.map(b => <article key={b.key} className={'nb' + (b.retired ? ' nb-retired' : '')}>
      <header><span className="chat-avatar" aria-hidden="true">{b.short}</span><div><h3>{b.name}</h3><small>Generation {b.generation} · born {day(b.bornAt)}{b.retired ? ' · retired ' + day(b.retired) : ''}</small></div></header>
      <p>{describe(b.genome)}</p>
      <ul className="nb-genes">{Object.entries(b.from).map(([gene, key]) => <li key={gene}><span>{GENES[gene].label}</span><b>{name(key)}</b></li>)}</ul>
      <small className="muted">Parents: {b.parents.map(p => name(p.key) + ' (' + money(p.profit) + ')').join(', ')}{season[b.key] ? ' · this season ' + money(season[b.key].profit) + ' RON over ' + season[b.key].settled + ' tickets' : ''}</small>
    </article>)}</div></section>}
    <section><h3 className="lb-sub">If the month ended now</h3>
      {preview ? <div className="nb preview">
        <p>Parents: {preview.winners.map(w => <b key={w.key}>{name(w.key)} ({money(w.profit)} RON) </b>)}</p>
        <ul className="nb-genes">{Object.entries(preview.child.from).map(([gene, key]) => <li key={gene}><span>{GENES[gene].label}</span><b>{name(key)}</b></li>)}</ul>
        <p className="muted">{describe(preview.child.genome)}</p>
      </div> : <p className="muted">Nobody qualifies yet: a parent needs a profit with {NURSERY.minSettled}+ settled tickets this season.</p>}
    </section>
  </div>;
}
