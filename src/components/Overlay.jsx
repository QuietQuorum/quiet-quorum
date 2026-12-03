import { useLayoutEffect, useRef } from 'react';
import { growFromPoint } from '../services/motion';

export default function Overlay({ label, onClose, children }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    // The panel grows out of the place that was tapped.
    growFromPoint(dialog.querySelector('[data-grow]'));
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} aria-label={label} className="overlay-root" onCancel={e => { e.preventDefault(); onClose(); }}>
    {children}
  </dialog>;
}
