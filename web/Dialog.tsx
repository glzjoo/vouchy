import { useLayoutEffect, useRef, type ReactNode } from 'react';

/** The browser's own dialog: it keeps the keyboard inside, closes on Escape and puts the focus back. */
export function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  // A layout effect, because the dialog must close before it is removed. Otherwise the focus is lost.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} className="dialog" aria-label={title} onCancel={close}>
      <div className="dialog-top">
        <h2 className="dialog-title">{title}</h2>
        <button className="button-small" onClick={close}>Close</button>
      </div>
      <div className="dialog-body" tabIndex={0} role="region" aria-label={`${title}, details`}>{children}</div>
    </dialog>
  );
}
