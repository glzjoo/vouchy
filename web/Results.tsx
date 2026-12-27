import { StickyNote } from '@plop-ui/react';
import { useState } from 'react';
import type { AttackResult, QuizResult, Run } from '../src/stage.ts';
import { points, signed } from './Agents.tsx';
import { RUN_NAMES, RunButton, type Act } from './Controls.tsx';
import { Dialog } from './Dialog.tsx';

const ATTACKS = [
  { name: 'impersonation', label: 'Run impersonation', plan: 'A bad agent resends real messages, then hands in work under the name of Reader B.' },
  { name: 'fake-reviews', label: 'Run fake reviews', plan: '20 fake accounts praise each other. Then they try it with 20 owners, and then with an insider.' },
  { name: 'bad-work', label: 'Run bad work', plan: 'Invented quotes, then real quotes with useless questions, then a Checker that never reads the quiz.' },
] as const;

/** The finished quiz or attack. */
export function Results({ run }: { run: Run | null }) {
  if (!hasResult(run) && run?.status !== 'running') return null;
  return (
    <section className="results" aria-label="Result">
      {run?.attack && <AttackSummary attack={run.attack} />}
      {run?.quiz && <QuizSummary quiz={run.quiz} />}
      {!hasResult(run) && <p className="waiting">The result will show here.</p>}
    </section>
  );
}

/** One column for each attack: what it will try, above the button that runs it. A result takes the place of the notes. */
export function AttackBar({ run, act }: { run: Run | null; act: Act }) {
  const running = run?.status === 'running';
  const showPlans = !running && !hasResult(run);
  // On a phone these buttons are far below the result, so go back up to what Vouchy says about it.
  const attack: Act = (path) => {
    document.querySelector('.taskbar')?.scrollIntoView({ block: 'nearest' });
    return act(path);
  };
  return (
    <section className={`attacks ${showPlans ? '' : 'attacks-row'}`} aria-label="Attacks">
      <h2 className="lettering">Attack the network</h2>
      <ul className="attack-columns">
        {ATTACKS.map(({ name, label, plan }) => (
          <li key={name}>
            {showPlans && <StickyNote role="note" tilt={0}>{plan}</StickyNote>}
            <RunButton label={label} path={`attacks/${name}`} running={running} act={attack} variant="plain" />
          </li>
        ))}
      </ul>
    </section>
  );
}

const hasResult = (run: Run | null) => Boolean(run?.attack ?? run?.quiz);

/** The button next to what Vouchy says, and the window it opens. */
export function OpenReport({ run }: { run: Run | null }) {
  const [open, setOpen] = useState(false);
  if (!run?.attack && !run?.quiz) return null;
  return (
    <>
      <button className="button-quiet" onClick={() => setOpen(true)}>{run.attack ? 'Open attack report' : 'Open quiz'}</button>
      {open && (
        <Dialog title={run.attack ? RUN_NAMES[run.name] : "Ana's quiz about mangroves"} close={() => setOpen(false)}>
          {run.attack?.versions.map((version) => <VersionReport key={version.title} version={version} />)}
          {run.quiz && <FullQuiz quiz={run.quiz} />}
        </Dialog>
      )}
    </>
  );
}

/** An agent that only stepped in to finish the job is left to the full report, so three versions fit the 660px demo window. */
function AttackSummary({ attack }: { attack: AttackResult }) {
  return (
    <div className="card versions">
      {attack.versions.map(({ title, scores, gotThrough }) => (
        <div key={title} className="version">
          <Verdict gotThrough={gotThrough} />
          <div>
            <h3>{title}</h3>
            <ul className="scores">
              {scores.filter(({ role }) => role !== 'replacement').map((change) => <ScoreChange key={change.name} {...change} />)}
            </ul>
          </div>
        </div>
      ))}
    </div>
  );
}

function ScoreChange({ name, role, before, after }: AttackResult['versions'][number]['scores'][number]) {
  const change = after - before;
  return (
    <li>
      <span>{name}</span>
      <span className="score-change">
        <span className="sr-only">before </span>{points(before)}
        <span aria-hidden="true">{'\u2192'}</span>
        <span className="sr-only">, after </span>{points(after)}
        {change === 0 ? <small>no change</small> : <strong className={colourOf(role, change)}>{signed(change)}</strong>}
      </span>
    </li>
  );
}

/** Green is good for the network and red is bad, so an attacker that gains points is red. Its losses stay plain. */
function colourOf(role: string, change: number): string {
  if (role === 'attacker') return change > 0 ? 'text-refused' : '';
  return change > 0 ? 'text-signed' : 'text-refused';
}

function Verdict({ gotThrough }: { gotThrough: string[] }) {
  const blocked = gotThrough.length === 0;
  return <strong className={`stamp ${blocked ? 'text-signed' : 'text-refused'}`}>{blocked ? 'Blocked' : 'Got through'}</strong>;
}

function VersionReport({ version }: { version: AttackResult['versions'][number] }) {
  const { title, scene, attempts, scores, notes, gotThrough } = version;
  return (
    <article className="report">
      <h3 className="dialog-heading">{title}</h3>
      <Verdict gotThrough={gotThrough} />
      {gotThrough.length > 0 && <List items={gotThrough} />}
      <h4>Before the attack</h4>
      <List items={scene} />
      <h4>What was tried, and the answer</h4>
      <ul>
        {attempts.map(({ action, answers }) => {
          const worked = answers.filter((answer) => answer.succeeded).length;
          return (
            <li key={action}>
              {action}. <strong className={worked > 0 ? 'text-refused' : 'text-signed'}>{worked} of {answers.length} worked.</strong>{' '}
              {answers.length > 1 ? 'First answer: ' : ''}{answers[0]?.reason}
            </li>
          );
        })}
      </ul>
      <h4>Scores</h4>
      <ul>
        {scores.map(({ name, role, before, after, events }) => (
          <li key={name}>
            <strong>{name}</strong> ({role}): {points(before)} before, {points(after)} after
            {events.length > 0 && <List items={events.map((event) => `${signed(event.points)}: ${event.reason}`)} />}
          </li>
        ))}
      </ul>
      <h4>Notes</h4>
      <List items={notes} />
    </article>
  );
}

function QuizSummary({ quiz: { questions } }: { quiz: QuizResult }) {
  return (
    <div className="card">
      <h2 className="lettering">Ana&apos;s quiz</h2>
      <ol className="question-list">
        {questions.map(({ question }) => <li key={question}>{question}</li>)}
      </ol>
    </div>
  );
}

function FullQuiz({ quiz: { questions, flagged, reason } }: { quiz: QuizResult }) {
  return (
    <>
      <p>{reason}. {flagged.length > 0 ? 'Ana should look at the flagged questions.' : 'No question was flagged.'}</p>
      <ol className="quiz">
        {questions.map(({ question, options, answer, quote }, index) => (
          <li key={question}>
            <strong>{question}</strong>
            {flagged.includes(index + 1) && <strong className="text-refused"> Flagged: the Checker answered differently</strong>}
            <ul>
              {Object.entries(options).map(([letter, text]) => (
                <li key={letter}>{letter}. {text}{letter === answer && <strong className="text-signed"> &#10003; Correct answer</strong>}</li>
              ))}
            </ul>
            <p>From the source: &ldquo;{quote}&rdquo;</p>
          </li>
        ))}
      </ol>
    </>
  );
}

function List({ items }: { items: string[] }) {
  return <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>;
}
