import type { ActivityItem, ControlItem, MessageItem } from '../src/network/activity.ts';

export function Activity({ items }: { items: ActivityItem[] }) {
  return (
    <aside className="activity" aria-labelledby="activity-title">
      <h2 id="activity-title" className="activity-title">
        <span className="lettering">Live activity</span> <span className="detail">newest first</span>
      </h2>
      {items.length === 0 && (
        <p className="p-4">Every signed message, choice and stop will show here, with its reason. Press Start task to see the first one.</p>
      )}
      <ol className="activity-list" tabIndex={0} aria-label="Messages and decisions">
        {items.map((item) => (item.kind === 'message' ? <MessageRow key={item.id} item={item} /> : <ControlRow key={item.id} item={item} />))}
      </ol>
    </aside>
  );
}

function MessageRow({ item }: { item: MessageItem }) {
  const { at, type, sender, signatureValid, forgedBy, accepted, reason } = item;
  const [did, triedTo] = type ? WORDS[type] : ['sent something', 'send something unreadable'];
  const who = signatureValid ? sender : `Someone using the name ${sender}`;
  return (
    <li className={accepted ? 'entry' : 'entry entry-refused'}>
      <p className="entry-title">{accepted ? `${sender} ${did}` : `${who} tried to ${triedTo}`}</p>
      <p>{reason}</p>
      <p className="entry-marks">
        <Time at={at} />
        {accepted && signatureValid ? <span className="text-signed">{'\u2713'} Accepted, signature valid</span> : (
          <>
            <span className={accepted ? 'text-signed' : 'text-refused'}>{accepted ? '\u2713 Accepted' : '\u2717 Refused'}</span>
            <span className={signatureValid ? 'text-signed' : 'text-refused'}>
              {signatureValid ? '\u2713 Signature valid' : '\u2717 Signature not valid'}
            </span>
            {forgedBy && <span>Really signed by {forgedBy}</span>}
          </>
        )}
      </p>
    </li>
  );
}

function ControlRow({ item: { at, action, agent } }: { item: ControlItem }) {
  return (
    <li className="entry entry-control">
      <p className="entry-title">A person {action === 'stop' ? 'stopped' : 'resumed'} {agent ?? 'every agent'}</p>
      <p>{action === 'stop' ? 'The network refuses everything it sends, including work in progress.' : 'It can be hired again.'}</p>
      <p className="entry-marks"><Time at={at} /></p>
    </li>
  );
}

function Time({ at }: { at: number }) {
  return <time dateTime={new Date(at).toISOString()}>{new Date(at).toLocaleTimeString('en-GB')}</time>;
}

/** What a sender did, and how to say it when the network refused. */
const WORDS: Record<NonNullable<MessageItem['type']>, [did: string, triedTo: string]> = {
  'register-owner': ['registered as an owner', 'register as an owner'],
  'register-agent': ['joined the network', 'join the network'],
  hire: ['chose a partner', 'hire someone'],
  accept: ['accepted a task', 'accept a task'],
  deliver: ['handed in work', 'hand in work'],
  confirm: ['signed off a finished task', 'sign off a finished task'],
  vouch: ['vouched for an agent', 'vouch for an agent'],
  review: ['sent a review', 'send a review'],
};
