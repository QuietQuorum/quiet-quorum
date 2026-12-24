import React, { useState } from 'react';

/** Type the price your bookmaker shows: graded with the conclave's chance, the same rule as the chair's verdict. */
export default function YourPrice({ outcomes, check }) {
  const [side, setSide] = useState(outcomes[0]?.side), [price, setPrice] = useState('');
  const o = outcomes.find(x => x.side === side) || outcomes[0], res = check(o, price);
  return <section className="your-price" aria-label="Check your own price">
    <h3>Your bookmaker’s price</h3>
    <p className="muted">The feed often has one bookmaker only. Type what Superbet or Betano pays, and see if it is worth it.</p>
    <div className="your-price-row">
      <select aria-label="Outcome" value={o?.side} onChange={e => setSide(e.target.value)}>{outcomes.map(x => <option key={x.side} value={x.side}>{x.label}</option>)}</select>
      <input aria-label="Your price" inputMode="decimal" placeholder={o ? o.price.toFixed(2) : '2.00'} value={price} onChange={e => setPrice(e.target.value)} />
    </div>
    {res ? <p className="your-price-result" data-grade={res.grade} role="status"><b>{res.grade} bet</b> {res.text}</p>
      : o && <p className="muted">It would turn good from about {(1.03 / o.chance).toFixed(2)}.</p>}
  </section>;
}
