import type { LlmSet } from '../llm/client.ts';
import type { CheckResult } from '../network/types.ts';
import type { Agent, DoWork } from './agent.ts';
import { answerQuiz } from './checker.ts';
import { writeQuiz } from './quizmaker.ts';
import { readSource } from './reader.ts';

export interface Team {
  llm: LlmSet;
  /** Every working agent, by ID. */
  agents: Map<string, Agent>;
}

export interface QuizJob {
  quizTaskId: number;
  readTaskId: number;
  readerId: string;
  checkTaskId: number;
  /** How the Checker's answers compared with the key. */
  result: CheckResult;
}

/**
 * How one quiz gets made. `teacher` is a made-up teacher account.
 * Whenever work fails its check, whoever hired that agent looks again. The failed agent is
 * skipped the next time, so this ends when the work passes or nobody is left to ask.
 */
export async function makeQuiz(teacher: Agent, sourceText: string, team: Team): Promise<QuizJob> {
  for (;;) {
    // 1. The teacher's request finds a Quizmaker.
    const quiz = teacher.hire({ kind: 'quiz', sourceText });
    const quizmaker = findAgent(team, quiz.workerId);
    quizmaker.accept(quiz.taskId);

    // 2. The Quizmaker finds a Reader, who returns facts with exact quotes.
    const read = await hireUntilDone(quizmaker, 'read', quiz.taskId, readSource, team);

    // 3. The Quizmaker writes 5 questions from those facts.
    const quizCheck = await quizmaker.work(quiz.taskId, writeQuiz, team.llm);
    if (quizCheck.verdict === 'failed') continue;

    // 4. The Reader finds a Checker. The Quizmaker doesn't pick its own marker.
    // 5. The Checker answers without seeing the key. The network removes it.
    const firstCheck = await hireUntilDone(read.worker, 'check', quiz.taskId, answerQuiz, team);

    // 6. The network has compared the answers with the key. If too few match, a second Checker looks.
    // If that doesn't settle it, the quiz is flagged for the teacher and nobody gains or loses.
    const check = firstCheck.result.verdict === 'passed' ? firstCheck : await secondOpinion(read.worker, quiz.taskId, firstCheck, team);
    if (check.result.verdict === 'passed') teacher.confirm(quiz.taskId);
    return { quizTaskId: quiz.taskId, readTaskId: read.taskId, readerId: read.worker.id, checkTaskId: check.taskId, result: check.result };
  }
}

interface PartDone {
  taskId: number;
  worker: Agent;
  result: CheckResult;
}

/** Hires someone for part of a quiz and waits for the work. If it fails, hires someone else. */
async function hireUntilDone(hirer: Agent, kind: 'read' | 'check', quizTaskId: number, doWork: DoWork, team: Team): Promise<PartDone> {
  for (;;) {
    const part = await hireOnce(hirer, kind, quizTaskId, doWork, team);
    if (part.result.verdict !== 'failed') return part;
  }
}

/** Asks another Checker, if there is one to ask. Otherwise the first result stands. */
async function secondOpinion(reader: Agent, quizTaskId: number, first: PartDone, team: Team): Promise<PartDone> {
  while (reader.findPartner({ kind: 'check', parentTaskId: quizTaskId }).chosenId) {
    const second = await hireOnce(reader, 'check', quizTaskId, answerQuiz, team);
    if (second.result.verdict !== 'failed') return second;
  }
  return first;
}

async function hireOnce(hirer: Agent, kind: 'read' | 'check', quizTaskId: number, doWork: DoWork, team: Team): Promise<PartDone> {
  const { taskId, workerId } = hirer.hire({ kind, parentTaskId: quizTaskId });
  const worker = findAgent(team, workerId);
  worker.accept(taskId);
  const result = await worker.work(taskId, doWork, team.llm);
  if (result.verdict === 'passed') hirer.confirm(taskId);
  return { taskId, worker, result };
}

function findAgent(team: Team, id: string): Agent {
  const agent = team.agents.get(id);
  if (!agent) throw new Error(`Agent ${id} is registered but not running`);
  return agent;
}
