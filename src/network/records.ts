import { verifyText } from './crypto.ts';
import type { Db } from './db.ts';
import { scoreOf } from './reputation.ts';
import {
  type CheckResult, type Decision, type DirectoryEntry, type Envelope, type Facts, type JobSoFar, type Member, type Need,
  type Profile, type TaskKind, type TaskView, type WorkInput,
} from './types.ts';

// Reads members and tasks from the database. Nothing here changes anything.

/** Thrown when a message breaks a rule. The door turns it into a refusal with this reason. */
export class Refusal extends Error {}

export interface Task {
  id: number;
  kind: TaskKind;
  parentTaskId: number | null;
  requesterId: string;
  workerId: string;
  input: WorkInput;
  output: string | null;
  status: 'hired' | 'accepted' | 'delivered' | 'failed' | 'finished' | 'stopped';
  check: CheckResult | null;
  deliverMessageId: number | null;
}

/** Failed or stopped work leaves the job open, so someone else can be hired for it. */
export function isAbandoned({ status }: Task): boolean {
  return status === 'failed' || status === 'stopped';
}

/** Too few of this Checker's answers match the key, and nobody has settled yet who is wrong. */
export function isDoubtful({ status, check }: Task): boolean {
  return status === 'delivered' && check?.verdict === 'needs a person';
}

export function findMember(db: Db, id: string): Member | null {
  const owner = db.prepare('SELECT * FROM owners WHERE id = ?').get(id);
  if (owner) {
    return {
      id,
      kind: 'owner',
      name: String(owner.name),
      publicKey: String(owner.public_key),
      ownerId: id,
      permissions: ['hire:quiz'], // All a teacher account can do is ask for a quiz.
      status: 'active',
    };
  }
  const agent = db.prepare('SELECT * FROM agents WHERE id = ?').get(id);
  if (!agent) return null;
  const profile = JSON.parse(String(agent.profile)) as Profile;
  return {
    id,
    kind: 'agent',
    name: profile.name,
    publicKey: String(agent.public_key),
    ownerId: profile.ownerId,
    permissions: profile.permissions,
    status: agent.status as Member['status'],
  };
}

export function getMember(db: Db, id: string): Member {
  const member = findMember(db, id);
  if (!member) throw new Refusal('There is no such member');
  return member;
}

/**
 * The agent whose key made this signature, or null. Used when a signature doesn't match the name
 * on the message, to find out who really sent it.
 */
export function findSigner(db: Db, { body, signature }: Envelope): Member | null {
  const signer = db
    .prepare('SELECT id, public_key FROM agents')
    .all()
    .find((row) => verifyText(body, signature, String(row.public_key)));
  return signer ? findMember(db, String(signer.id)) : null;
}

/** Every agent, with its signed profile and its record so far. */
export function directory(db: Db): DirectoryEntry[] {
  const rows = db
    .prepare(
      `SELECT agents.*, owners.name AS owner_name,
         (SELECT COUNT(*) FROM tasks WHERE worker_id = agents.id AND status = 'finished') AS finished_tasks,
         (SELECT voucher.name FROM vouches JOIN agents AS voucher ON voucher.id = vouches.voucher_id
          WHERE vouches.newcomer_id = agents.id AND vouches.status = 'open') AS vouched_by,
         EXISTS (SELECT 1 FROM vouches WHERE newcomer_id = agents.id AND vouches.status = 'lost') AS vouch_lost
       FROM agents JOIN owners ON owners.id = agents.owner_id
       ORDER BY registered_order`,
    )
    .all();
  return rows.map((row) => ({
    ...(JSON.parse(String(row.profile)) as Profile),
    ownerName: String(row.owner_name),
    founding: row.founding === 1,
    vouchedBy: row.vouched_by === null ? null : String(row.vouched_by),
    vouchLost: row.vouch_lost === 1,
    status: row.status as DirectoryEntry['status'],
    score: scoreOf(db, String(row.id)),
    finishedTasks: Number(row.finished_tasks),
    registeredOrder: Number(row.registered_order),
  }));
}

export function getTask(db: Db, taskId: number): Task {
  const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
  if (!row) throw new Refusal(`There is no task ${taskId}`);
  return toTask(row);
}

export function childTasks(db: Db, parentTaskId: number): Task[] {
  return db.prepare('SELECT * FROM tasks WHERE parent_task_id = ? ORDER BY id').all(parentTaskId).map(toTask);
}

function toTask(row: Record<string, unknown>): Task {
  return {
    id: Number(row.id),
    kind: row.kind as TaskKind,
    parentTaskId: row.parent_task_id === null ? null : Number(row.parent_task_id),
    requesterId: String(row.requester_id),
    workerId: String(row.worker_id),
    input: JSON.parse(String(row.input)) as WorkInput,
    output: row.output === null ? null : String(row.output),
    status: row.status as Task['status'],
    check: row.check_result === null ? null : (JSON.parse(String(row.check_result)) as CheckResult),
    deliverMessageId: row.deliver_message_id === null ? null : Number(row.deliver_message_id),
  };
}

/** The Reader's finished work for a quiz, or null if there is none yet. */
export function finishedRead(db: Db, quizTaskId: number): Task | null {
  return childTasks(db, quizTaskId).find((task) => task.kind === 'read' && task.status === 'finished') ?? null;
}

/** The facts a Quizmaker may use: only the ones its Reader delivered. */
export function factsFor(db: Db, quizTaskId: number): Facts['facts'] {
  const read = finishedRead(db, quizTaskId);
  return read?.output ? (JSON.parse(read.output) as Facts).facts : [];
}

const ROLE: Record<TaskKind, string> = { read: 'the Reader', quiz: 'the Quizmaker', check: 'the Checker' };

export function jobSoFar(db: Db, hirerId: string, need: Need): JobSoFar {
  const ownersInvolved = new Map<string, string>();
  const involve = (memberId: string, role: string) => {
    const member = findMember(db, memberId);
    if (member) ownersInvolved.set(member.ownerId, role);
  };

  if (need.kind === 'quiz') {
    involve(hirerId, 'the one asking for the quiz');
    const failed = db
      .prepare(`SELECT worker_id FROM tasks WHERE kind = 'quiz' AND status = 'failed' AND requester_id = ? AND input = ?`)
      .all(hirerId, JSON.stringify({ sourceText: need.sourceText }));
    return { ownersInvolved, failedAgentIds: new Set(failed.map((row) => String(row.worker_id))) };
  }

  const quiz = getTask(db, need.parentTaskId);
  const children = childTasks(db, quiz.id);
  involve(quiz.requesterId, 'the one asking for the quiz');
  for (const task of [quiz, ...children]) {
    if (!isAbandoned(task)) involve(task.workerId, ROLE[task.kind]);
  }
  const failed = children.filter((task) => task.kind === need.kind && task.status === 'failed');
  return { ownersInvolved, failedAgentIds: new Set(failed.map((task) => task.workerId)) };
}

export function viewTask(db: Db, memberId: string, taskId: number): TaskView {
  const task = getTask(db, taskId);
  if (memberId !== task.requesterId && memberId !== task.workerId) {
    throw new Refusal(`Task ${taskId} belongs to other members`);
  }
  const input = task.kind === 'quiz' ? { ...task.input, facts: factsFor(db, taskId) } : task.input;
  return { taskId, kind: task.kind, status: task.status, input, output: task.output, check: task.check };
}

export function getDecision(db: Db, taskId: number): Decision {
  const row = db.prepare('SELECT * FROM decisions WHERE task_id = ?').get(taskId);
  if (!row) throw new Error(`Task ${taskId} has no decision`);
  return {
    candidates: JSON.parse(String(row.candidates)) as Decision['candidates'],
    chosenId: String(row.chosen_id),
    reason: String(row.reason),
  };
}
