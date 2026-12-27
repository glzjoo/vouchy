import { useState } from 'react';
import type { AttackResult, QuizResult, Run } from '../src/stage.ts';
import { points, signed } from './Agents.tsx';
import { RUN_NAMES, RunButton, type Act } from './Controls.tsx';
import { Dialog } from './Dialog.tsx';

const ATTACKS = [
  { name: 'impersonation', label: 'Run impersonation' },
  { name: 'fake-reviews', label: 'Run fake reviews' },
  { name: 'bad-work', label: 'Run bad work' },
];

export function Results({ run, act }: { run: Run | null; act: Act }) {
  const running = run?.status === 'running';
  return (
    <section className="results" aria-label="Attacks and results">
      <div className="attack-buttons">
        <h2 className="results-title">Attack the network</h2>
        {ATTACKS.map(({ name, label }) => (
          <RunButton key={name} label={label} path={`attacks/${name}`} running={running} act={act} />
        ))}
      </div>
      {run?.attack && <AttackSummary name={RUN_NAMES[run.name]} attack={run.attack} />}
      {run?.quiz && <QuizSummary quiz={run.quiz} />}
      {!run?.attack && !run?.quiz && (
        <p>{running ? 'The result will show here.' : 'Each attack starts from a clean network, then shows what was tried and every score before and after.'}</p>
      )}
    </section>
  );
}

function AttackSummary({ name, attack }: { name: string; attack: AttackResult }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="versions">
        {attack.versions.map(({ title, scores, gotThrough }) => (
          <div key={title}>
            <h3 className="version-title"><Verdict gotThrough={gotThrough} /> {title}</h3>
            <table className="scores">
              <tbody>
                {scores.map(({ name, before, after }) => (
                  <tr key={name}>
                    <th scope="row">{name}</th>
                    <td><strong>{points(before)}</strong> before</td>
                    <td><strong>{points(after)}</strong> after</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
      <button className="button-small" onClick={() => setOpen(true)}>Open attack report</button>
      {open && (
        <Dialog title={name} close={() => setOpen(false)}>
          {attack.versions.map((version) => <VersionReport key={version.title} version={version} />)}
        </Dialog>
      )}
    </>
  );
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

function QuizSummary({ quiz: { questions, flagged, reason } }: { quiz: QuizResult }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="mb-2">
        <h3 className="version-title">Ana&apos;s quiz: {reason}</h3>
        <ol className="question-list">
          {questions.slice(0, 2).map(({ question }) => <li key={question}>{question}</li>)}
        </ol>
      </div>
      <button className="button-small" onClick={() => setOpen(true)}>Open quiz</button>
      {open && (
        <Dialog title="Ana's quiz about mangroves" close={() => setOpen(false)}>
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
        </Dialog>
      )}
    </>
  );
}

function List({ items }: { items: string[] }) {
  return <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>;
}
