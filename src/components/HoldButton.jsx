import React, { useEffect, useRef, useState } from 'react';

const HOLD = 800; // ms: long enough to change your mind

/**
 * A button for actions that are hard to undo: hold to confirm, let go or slide
 * off to cancel. Keyboard and assistive technology get a normal confirmation.
 */
export default function HoldButton({ onConfirm, confirmText, className = '', children, disabled }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef(null);
  const cancel = () => { clearTimeout(timer.current); setHolding(false); };
  useEffect(() => () => clearTimeout(timer.current), []);
  return <button type="button" disabled={disabled} className={'hold-button ' + className} data-holding={holding}
    style={{ '--hold': HOLD + 'ms' }}
    onPointerDown={e => {
      if (e.button !== 0 || disabled) return;
      setHolding(true);
      timer.current = setTimeout(() => { setHolding(false); onConfirm(); }, HOLD);
    }}
    onPointerUp={cancel} onPointerLeave={cancel} onPointerCancel={cancel} onContextMenu={e => e.preventDefault()}
    // detail 0: the click came from a keyboard or screen reader, not a pointer.
    onClick={e => { if (e.detail === 0 && window.confirm(confirmText)) onConfirm(); }}>
    <span>{holding ? 'Keep holding…' : children}</span>
  </button>;
}
