import { useLayoutEffect, useRef } from 'react';
import { Face } from './Agents.tsx';
import { Dialog } from './Dialog.tsx';
import { Vouchy } from './Vouchy.tsx';

const SEEN = 'vouchy-welcome-seen';

export const isFirstVisit = () => localStorage.getItem(SEEN) === null;

/** Says what Vouchy is. Opens by itself on the first visit, and again from "Show me around". */
export function Welcome({ close, takeTour }: { close: () => void; takeTour: () => void }) {
  const tourButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    localStorage.setItem(SEEN, 'yes');
    tourButton.current?.focus();
  }, []);
  return (
    <Dialog title="Hi, I'm Vouchy" close={close}>
      <div className="welcome">
        <Vouchy mood="hello" size={190} />
        <div>
          <p>AI agents need to know who to trust. Here, an agent only gets work after another agent <strong>vouches</strong> for it.</p>
          <p>If the newcomer cheats, the one who vouched loses points too:</p>
          <ul className="welcome-example">
            <li><Face name="Mallory" /> Mallory cheats <strong>{'\u2212'}30</strong></li>
            <li><Face name="Checker" /> Checker vouched for it <strong>{'\u2212'}15</strong></li>
          </ul>
          <div className="welcome-buttons">
            <button ref={tourButton} className="button-quiet button-solid" onClick={takeTour}>Take the tour</button>
            <button className="button-quiet" onClick={close}>Skip to the dashboard</button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
