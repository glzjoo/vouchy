import { mkdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { makeQuiz, type QuizJob } from './agents/job.ts';
import { whatGotThrough, type Report } from './attacks/report.ts';
import { chooseClients, type LlmSet, type Mode } from './llm/client.ts';
import { activitySince, lastMessageId, latestHires, openTaskOf, type ActivityItem, type Hire } from './network/activity.ts';
import { directory, viewTask } from './network/records.ts';
import { eventsOf } from './network/reputation.ts';
import { quizSchema, type DirectoryEntry, type Envelope, type Quiz, type ReputationEvent, type Result } from './network/types.ts';
import { createWorld, type World } from './network/world.ts';
import { launchAttack, type AttackName } from './run-attack.ts';
import { readSourceFile, registerEveryone, runPastQuizzes, type Seeded } from './seed.ts';

/** What the dashboard is showing: a job Ana asked for, or an attack. */
export interface Run {
  name: 'task' | AttackName;
  status: 'running' | 'finished' | 'stopped';
  /** Why it stopped, when it did. */
  error: string | null;
  quiz: QuizResult | null;
  attack: AttackResult | null;
}

export interface QuizResult {
  questions: Quiz['questions'];
  /** Question numbers (from 1) the Checker answered differently. */
  flagged: number[];
  reason: string;
}

export interface AttackResult {
  /** `gotThrough` is empty when the network blocked everything in that version. */
  versions: (Report['versions'][number] & { gotThrough: string[] })[];
}

export interface AgentView extends DirectoryEntry {
  events: ReputationEvent[];
  /** The score when the current run began. */
  scoreBefore: number;
  /** The task it is working on right now. Null once the run is over, even if a task was left open. */
  openTask: number | null;
}

export interface DashboardState {
  mode: Mode;
  sourceText: string;
  run: Run | null;
  agents: AgentView[];
  hires: Hire[];
  activity: ActivityItem[];
}

export interface StageOptions {
  /** Used for new work. The past quizzes behind the starting scores always come from recordings. */
  llm: LlmSet;
  /** How long each recorded answer takes, so a person can follow and press Stop halfway. */
  replayDelayMs: number;
  dbPath: string;
  keysFolder?: string;
}

const SOURCE = readSourceFile('mangroves');

/** Thrown when a button is pressed at the wrong moment. */
export class Busy extends Error {}

/** The one network the dashboard shows, and the job or attack running in it. */
export class Stage {
  /** Settles when the latest reset is done. Every request waits for it. */
  ready: Promise<void>;
  readonly #options: StageOptions;
  #world!: World;
  #seeded!: Seeded;
  /** Everything before this message is the starting state. */
  #firstMessageId = 0;
  #scoresBefore = new Map<string, number>();
  #run: Run | null = null;
  #work: Promise<void> = Promise.resolve();

  constructor(options: StageOptions) {
    this.#options = options;
    this.ready = this.#build();
  }

  /** Stops whatever is running, throws the network away and builds the same starting state again. */
  reset(): Promise<void> {
    this.ready = this.ready.then(async () => {
      await this.#end();
      await this.#build();
    });
    return this.ready;
  }

  /** For the online copy, when a visitor leaves. The stage can't be used after this. */
  async close(): Promise<void> {
    await this.ready;
    await this.#end();
  }

  async #end(): Promise<void> {
    this.#world.stopAll();
    await this.#work; // The door now refuses the running job, so this ends at its next message.
    this.#world.db.close();
  }

  startTask(): void {
    this.#start('task', async (run) => {
      const { teacher, team } = this.#seeded;
      run.quiz = this.#readQuiz(await makeQuiz(teacher, SOURCE, team));
    });
  }

  /** Every attack begins from the clean starting state, like its command does, so the result is the same. */
  async startAttack(name: AttackName): Promise<void> {
    this.#refuseIfRunning();
    await this.reset();
    this.#start(name, async (run) => {
      const { versions } = await launchAttack(name, this.#world, this.#seeded);
      run.attack = { versions: versions.map((version) => ({ ...version, gotThrough: whatGotThrough(version) })) };
    });
  }

  stopAll(): void {
    this.#world.stopAll();
  }

  stop(agentId: string): void {
    this.#world.stop(agentId);
  }

  resume(agentId: string): void {
    this.#world.resume(agentId);
  }

  /** The same signed door every agent uses. A judge can attack it from outside. */
  receive(envelope: Envelope): Result {
    return this.#world.network.receive(envelope);
  }

  state(): DashboardState {
    const { db } = this.#world;
    return {
      mode: this.#options.llm.mode,
      sourceText: SOURCE,
      run: this.#run,
      agents: directory(db).map((agent) => ({
        ...agent,
        events: eventsOf(db, agent.agentId),
        scoreBefore: this.#scoresBefore.get(agent.agentId) ?? 0,
        openTask: this.#run?.status === 'running' ? openTaskOf(db, agent.agentId) : null,
      })),
      hires: latestHires(db, this.#firstMessageId),
      activity: activitySince(db, this.#firstMessageId),
    };
  }

  async #build(): Promise<void> {
    const { dbPath, keysFolder, llm } = this.#options;
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true });
      rmSync(dbPath, { force: true });
    }
    this.#world = createWorld({ llm: chooseClients('replay'), dbPath, ...(keysFolder && { keysFolder }) });
    this.#seeded = registerEveryone(this.#world);
    await runPastQuizzes(this.#seeded);
    this.#seeded.team.llm = this.#slowReplay(llm);
    this.#firstMessageId = lastMessageId(this.#world.db);
    this.#rememberScores();
    this.#run = null;
  }

  #start(name: Run['name'], work: (run: Run) => Promise<void>): void {
    this.#refuseIfRunning();
    const run: Run = { name, status: 'running', error: null, quiz: null, attack: null };
    this.#run = run;
    this.#rememberScores();
    this.#work = work(run).then(
      () => { run.status = 'finished'; },
      (error: unknown) => {
        run.status = 'stopped';
        run.error = error instanceof Error ? error.message : String(error);
      },
    );
  }

  #refuseIfRunning(): void {
    if (this.#run?.status === 'running') throw new Busy('Something is already running. Wait for it, or press Reset demo.');
  }

  #rememberScores(): void {
    this.#scoresBefore = new Map(directory(this.#world.db).map(({ agentId, score }) => [agentId, score]));
  }

  #readQuiz({ quizTaskId, result }: QuizJob): QuizResult {
    const { output } = viewTask(this.#world.db, this.#seeded.teacher.id, quizTaskId);
    const { questions } = quizSchema.parse(JSON.parse(output ?? 'null'));
    return { questions, flagged: result.flagged, reason: result.reason };
  }

  /** Recorded answers come back at once. This makes them take as long as a real model roughly would. */
  #slowReplay(llm: LlmSet): LlmSet {
    if (llm.mode === 'live') return llm;
    return {
      mode: llm.mode,
      clientFor: (choice) => {
        const client = llm.clientFor(choice);
        return {
          ...client,
          complete: async (prompt, schema) => {
            await sleep(this.#options.replayDelayMs);
            return client.complete(prompt, schema);
          },
        };
      },
    };
  }
}
