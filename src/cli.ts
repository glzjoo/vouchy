import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeQuiz } from './agents/job.ts';
import { formatReport } from './attacks/report.ts';
import { loadEnv } from './env.ts';
import { chooseClients, recordingClients, type LlmSet } from './llm/client.ts';
import { directory, getDecision, viewTask } from './network/records.ts';
import { eventsOf } from './network/reputation.ts';
import { modelLabel, quizSchema, type ReputationEvent } from './network/types.ts';
import { createWorld, type World } from './network/world.ts';
import { isAttackName, runAttack } from './run-attack.ts';
import { readSourceFile, quizWithBadReader, SOURCES, registerEveryone, runPastQuizzes } from './seed.ts';

const DATA = join(import.meta.dirname, '../data');
const RESULTS = join(import.meta.dirname, '../docs/attack-results');

async function demo(llm: LlmSet): Promise<void> {
  // Start clean every time. Keys are kept, so agents keep their IDs.
  const dbPath = join(DATA, 'demo.db');
  mkdirSync(DATA, { recursive: true });
  rmSync(dbPath, { force: true });
  const world = createWorld({ llm, dbPath, keysFolder: join(DATA, 'keys') });

  title(`Vouchy demo. Mode: ${llm.mode.toUpperCase()}${llm.mode === 'replay' ? ' (recorded answers, no API key)' : ''}`);
  const seeded = registerEveryone(world);
  await runPastQuizzes(seeded);
  printAgents(world);

  title('Part 1: Ana asks for a quiz about mangroves');
  const good = await makeQuiz(seeded.teacher, readSourceFile('mangroves'), seeded.team);
  printTask(world, 'Ana looks for a Quizmaker', good.quizTaskId);
  printTask(world, 'The Quizmaker looks for a Reader', good.readTaskId);
  printTask(world, 'The Reader looks for a Checker', good.checkTaskId);
  title('The quiz');
  printQuiz(world, good.quizTaskId, seeded.teacher.id, good.result.flagged);

  title('Part 2: Ana asks for the same quiz again, and Reader B turns bad');
  console.log('Reader B hands in invented quotes. They are scripted, not written by a model.');
  const eventsBefore = countEvents(world);
  const { job, badTaskId } = await quizWithBadReader(world, seeded, readSourceFile('mangroves'));
  printTask(world, 'The Quizmaker looks for a Reader', badTaskId);
  printTask(world, 'The Quizmaker needs the same task done, and looks again', job.readTaskId);
  console.log(`\nThe quiz was still finished: ${job.result.reason}.`);

  title('Scores before and after part 2, with the new events behind them');
  printChanges(world, eventsBefore);
  world.db.close();
}

/**
 * Saves a real answer for every prompt the demo and the attacks can need. This is the only live command.
 * The demo hardly uses Checker B, so it then checks one quiz on each text while Checker is stopped.
 * The bad work attack comes last, because the Checker has to answer a quiz nothing else uses.
 */
async function record(): Promise<void> {
  const llm = recordingClients();
  await demo(llm);

  title('Recording Checker B on every text');
  const world = createWorld({ llm });
  const seeded = registerEveryone(world);
  await runPastQuizzes(seeded);
  world.stop(seeded.agent('Checker').id);
  for (const source of SOURCES) {
    const { result } = await makeQuiz(seeded.teacher, readSourceFile(source), seeded.team);
    console.log(`${source}: ${result.reason}`);
  }

  title('Recording the bad work attack');
  console.log(formatReport(await runAttack('bad-work', createWorld({ llm }))));
}

/** Each attack runs in its own fresh network, kept in memory, so it can't disturb the demo or another attack. */
async function attack(name = ''): Promise<void> {
  if (!isAttackName(name)) throw new Error(`There is no attack called "${name}"`);
  const report = formatReport(await runAttack(name, createWorld({ llm: chooseClients() })));
  console.log(report);
  mkdirSync(RESULTS, { recursive: true });
  writeFileSync(join(RESULTS, `${name}.txt`), report);
  console.log(`Saved to docs/attack-results/${name}.txt`);
}

function printAgents(world: World): void {
  title('Agents, with scores earned in 6 past quizzes');
  for (const agent of directory(world.db)) {
    const trust = agent.founding ? 'founding member' : agent.vouchedBy ? `vouched for by ${agent.vouchedBy}` : 'not vouched for';
    console.log(`\n${agent.name}  (score ${agent.score}, ${trust}, ID ${agent.agentId.slice(0, 8)})`);
    console.log(`  ${agent.description}`);
    console.log(`  Owner: ${agent.ownerName}.  Allowed to: ${agent.permissions.join(', ')}`);
    console.log(`  Runs on: ${modelLabel(agent.runsOn)}`);
  }
}

function printQuiz(world: World, quizTaskId: number, teacherId: string, flagged: number[]): void {
  const { output } = viewTask(world.db, teacherId, quizTaskId);
  const { questions } = quizSchema.parse(JSON.parse(output ?? 'null'));
  for (const [index, { question, options, answer, quote }] of questions.entries()) {
    const flag = flagged.includes(index + 1) ? '  [FLAGGED: the Checker answered differently]' : '';
    console.log(`\n${index + 1}. ${question}${flag}`);
    for (const [letter, text] of Object.entries(options)) {
      console.log(`   ${letter}. ${text}${letter === answer ? '  (key)' : ''}`);
    }
    console.log(`   Source: "${quote}"`);
  }
}

/** Every agent that was considered, why it won or lost, and what the log says about the delivery. */
function printTask(world: World, step: string, taskId: number): void {
  const { candidates, chosenId } = getDecision(world.db, taskId);
  console.log(`\n${step} (task ${taskId})`);
  for (const { agentId, name, score, finishedTasks, reason } of candidates) {
    console.log(`  ${agentId === chosenId ? 'WON ' : 'LOST'}  ${name.padEnd(12)} score ${score}, ${finishedTasks} finished: ${reason}`);
  }
  const delivery = world.db
    .prepare('SELECT reason FROM messages JOIN tasks ON tasks.deliver_message_id = messages.id WHERE tasks.id = ?')
    .get(taskId);
  console.log(`  Log:  ${delivery?.reason}`);
}

/** How many events each agent has so far, so printChanges can tell which ones are new. */
function countEvents(world: World): Map<string, number> {
  return new Map(directory(world.db).map(({ agentId }) => [agentId, eventsOf(world.db, agentId).length]));
}

function printChanges(world: World, eventsBefore: Map<string, number>): void {
  const total = (events: ReputationEvent[]) => events.reduce((sum, event) => sum + event.points, 0);
  for (const { agentId, name } of directory(world.db)) {
    const history = eventsOf(world.db, agentId);
    const newOnes = history.slice(eventsBefore.get(agentId));
    console.log(`\n${name}: ${total(history) - total(newOnes)} -> ${total(history)}`);
    for (const { points, taskId, reason } of newOnes) {
      console.log(`  ${points > 0 ? '+' : ''}${points}  ${taskId ? `task ${taskId}: ` : ''}${reason}`);
    }
  }
}

function title(text: string): void {
  console.log(`\n=== ${text} ===`);
}

loadEnv();

const COMMANDS: Record<string, () => Promise<void>> = {
  demo: () => demo(chooseClients()),
  attack: () => attack(process.argv[3]),
  record,
};

try {
  const command = COMMANDS[process.argv[2] ?? ''];
  if (!command) throw new Error(`Choose a command: ${Object.keys(COMMANDS).join(' or ')}`);
  await command();
} catch (error) {
  console.error(`\nStopped: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
}
