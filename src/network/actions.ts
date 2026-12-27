import { checkAnswers, checkFacts, checkQuiz, FACTS_NEEDED, hasEnoughToQuote, parseWork } from './checks.ts';
import { sha256, verifyText } from './crypto.ts';
import type { Db } from './db.ts';
import { discover } from './discovery.ts';
import { childTasks, directory, factsFor, findMember, finishedRead, getMember, getTask, isAbandoned, isDoubtful, jobSoFar, Refusal, type Task } from './records.ts';
import { canStake, MOST_REVIEW_POINTS, recordCheck, recordReview, STAKE } from './reputation.ts';
import { modelLabel, profileSchema, quizSchema, type CheckResult, type Message, type MessageOf, type Need, type Quiz, type WorkInput } from './types.ts';

// What each accepted message does. Only door.ts calls this, after it has checked the sender.

type Outcome = { reason: string; taskId?: number; check?: CheckResult };

export function perform(db: Db, message: Message, messageId: number): Outcome {
  switch (message.type) {
    case 'register-owner': return registerOwner(db, message, messageId);
    case 'register-agent': return registerAgent(db, message, messageId);
    case 'hire': return hire(db, message, messageId);
    case 'accept': return accept(db, message);
    case 'deliver': return deliver(db, message, messageId);
    case 'confirm': return confirm(db, message, messageId);
    case 'vouch': return vouch(db, message, messageId);
    case 'review': return review(db, message, messageId);
  }
}

function registerOwner(db: Db, { from, payload }: MessageOf<'register-owner'>, messageId: number): Outcome {
  refuseBadName(db, from, payload.name);
  db.prepare('INSERT INTO owners (id, name, public_key, message_id) VALUES (?, ?, ?, ?)')
    .run(from, payload.name, payload.publicKey, messageId);
  return { reason: `Registered owner ${payload.name}` };
}

function registerAgent(db: Db, { from, payload }: MessageOf<'register-agent'>, messageId: number): Outcome {
  const profile = parseWork(profileSchema, payload.profile);
  if (!profile) throw new Refusal('The profile is not in the agreed format');
  // Without this, an owner's signature could be copied onto a different agent.
  if (profile.agentId !== from) throw new Refusal('The profile was signed for a different agent');
  const owner = findMember(db, profile.ownerId);
  if (owner?.kind !== 'owner') throw new Refusal('The owner is not registered');
  if (!verifyText(payload.profile, payload.ownerSignature, owner.publicKey)) {
    throw new Refusal(`${owner.name} did not sign this profile`);
  }
  refuseBadName(db, from, profile.name);
  db.prepare(
    `INSERT INTO agents (id, registered_order, owner_id, name, public_key, profile, owner_signature, message_id)
     VALUES (?, (SELECT COUNT(*) + 1 FROM agents), ?, ?, ?, ?, ?, ?)`,
  ).run(from, owner.id, profile.name, payload.publicKey, payload.profile, payload.ownerSignature, messageId);
  return { reason: `Registered ${profile.name}, owned by ${owner.name}` };
}

/** Plain letters and numbers, with single spaces between words. */
const PLAIN_NAME = /^[A-Za-z0-9]+( [A-Za-z0-9]+)*$/;

/** Stops a newcomer from looking like someone else, for example with a foreign letter, a hidden character or different capitals. */
function refuseBadName(db: Db, id: string, name: string): void {
  if (findMember(db, id)) throw new Refusal('This key is already registered');
  if (!PLAIN_NAME.test(name)) throw new Refusal('A name can only have the letters A to Z, numbers and single spaces');
  const sameName = db
    .prepare('SELECT 1 FROM agents WHERE name = ? COLLATE NOCASE UNION SELECT 1 FROM owners WHERE name = ? COLLATE NOCASE')
    .get(name, name);
  if (sameName) throw new Refusal(`The name "${name}" is taken`);
}

function hire(db: Db, { from, payload }: MessageOf<'hire'>, messageId: number): Outcome {
  const { need, workerId } = payload;
  const input = buildInput(db, from, need);

  const agents = directory(db);
  const hirer = agents.find((agent) => agent.agentId === from); // Not found means it's a teacher account.
  if (hirer && !hirer.founding && !hirer.vouchedBy) throw new Refusal(`${hirer.name} can't hire: nobody has vouched for it`);

  // Don't take the hirer's word for it: run the same discovery again here.
  const decision = discover(agents, need.kind, jobSoFar(db, from, need));
  const chosen = decision.candidates.find((candidate) => candidate.agentId === workerId);
  if (!chosen) throw new Refusal('The chosen worker does not offer this skill');
  // Nobody can pick a favourite. Otherwise a fake teacher could keep giving easy work to a friend.
  if (workerId !== decision.chosenId) throw new Refusal(`${chosen.name} can't be hired: ${chosen.reason}`);

  const parentTaskId = need.kind === 'quiz' ? null : need.parentTaskId;
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO tasks (kind, parent_task_id, requester_id, worker_id, input, status, hire_message_id)
       VALUES (?, ?, ?, ?, ?, 'hired', ?)`,
    )
    .run(need.kind, parentTaskId, from, workerId, JSON.stringify(input), messageId);
  const taskId = Number(lastInsertRowid);
  db.prepare('INSERT INTO decisions (task_id, hirer_id, chosen_id, candidates, reason) VALUES (?, ?, ?, ?, ?)')
    .run(taskId, from, workerId, JSON.stringify(decision.candidates), decision.reason);
  return { reason: decision.reason, taskId };
}

/**
 * Builds what the worker will see from work already accepted by the door.
 * The hirer never passes it along, so it can't change the source or leak the answer key.
 */
function buildInput(db: Db, hirerId: string, need: Need): WorkInput {
  if (need.kind === 'quiz') {
    if (!hasEnoughToQuote(need.sourceText)) {
      throw new Refusal(`The source is too short for a quiz: it needs at least ${FACTS_NEEDED} different full sentences`);
    }
    return { sourceText: need.sourceText };
  }

  const quiz = getTask(db, need.parentTaskId);
  if (quiz.kind !== 'quiz') throw new Refusal(`Task ${quiz.id} is not a quiz`);
  const alreadyHired = childTasks(db, quiz.id).filter((task) => task.kind === need.kind && !isAbandoned(task));
  // One exception: if the first Checker's answers don't match the key, a second Checker may look.
  const secondOpinion = alreadyHired.length === 1 && isDoubtful(alreadyHired[0]!);
  if (alreadyHired.length > 0 && !secondOpinion) throw new Refusal(`Quiz ${quiz.id} already has someone for this`);

  if (need.kind === 'read') {
    if (quiz.workerId !== hirerId) throw new Refusal('Only the Quizmaker on this quiz can hire its Reader');
    if (quiz.status !== 'accepted') throw new Refusal(`Quiz ${quiz.id} is not being worked on`);
    return { sourceText: quiz.input.sourceText };
  }

  // You don't pick your own marker: the Reader hires the Checker, never the Quizmaker.
  if (finishedRead(db, quiz.id)?.workerId !== hirerId) {
    throw new Refusal('Only the Reader on this quiz can hire its Checker');
  }
  if (quiz.status !== 'delivered') throw new Refusal(`Quiz ${quiz.id} is not ready to be checked`);
  const questions = quizOf(quiz).questions.map(({ question, options }) => ({ question, options }));
  return { sourceText: quiz.input.sourceText, questions };
}

function accept(db: Db, { from, payload }: MessageOf<'accept'>): Outcome {
  const task = getTask(db, payload.taskId);
  if (task.workerId !== from) throw new Refusal(`Task ${task.id} was given to someone else`);
  if (task.status !== 'hired') throw new Refusal(`Task ${task.id} can't be accepted: it is ${task.status}`);
  setStatus(db, task.id, 'accepted');
  return { reason: `Took task ${task.id}`, taskId: task.id };
}

function deliver(db: Db, { from, payload }: MessageOf<'deliver'>, messageId: number): Outcome {
  const task = getTask(db, payload.taskId);
  if (task.workerId !== from) throw new Refusal(`Task ${task.id} was given to someone else`);
  if (task.status !== 'accepted') throw new Refusal(`Task ${task.id} can't be delivered: it is ${task.status}`);

  const check = checkWork(db, task, payload.output);
  const failed = check.verdict === 'failed';
  db.prepare('UPDATE tasks SET output = ?, status = ?, check_result = ?, deliver_message_id = ? WHERE id = ?')
    .run(payload.output, failed ? 'failed' : 'delivered', JSON.stringify(check), messageId, task.id);

  const cause = { taskId: task.id, messageId, reason: check.reason };
  const earnsPoints = isForTrustedTeacher(db, task);
  if (failed) recordCheck(db, from, false, cause);
  if (check.verdict === 'passed') {
    if (task.kind === 'read' && earnsPoints) recordCheck(db, from, true, cause);
    // A quiz earns nothing on delivery. The Quizmaker is paid when the Checker's answers match.
    if (task.kind === 'check') {
      const quiz = parentQuiz(db, task);
      if (earnsPoints) {
        recordCheck(db, from, true, cause);
        recordCheck(db, quiz.workerId, true, { ...cause, taskId: quiz.id });
      }
      failDoubtfulChecker(db, quiz.id, messageId, check.reason);
    }
  }
  const outcome = `Task ${task.id} ${failed ? 'failed its check' : 'was checked'}: ${check.reason}`;
  const unpaid = check.verdict === 'passed' && !earnsPoints ? '. No points, because the teacher is new' : '';
  return { reason: `${outcome}${unpaid}. It says it used ${modelLabel(payload.madeWith)}`, taskId: task.id, check };
}

/**
 * The first Checker disagreed with the key, but a second one agrees with it. So two members, with different
 * owners, back the same answers, and the first Checker's work counts as failed.
 */
function failDoubtfulChecker(db: Db, quizTaskId: number, messageId: number, secondResult: string): void {
  const first = childTasks(db, quizTaskId).find(isDoubtful);
  if (!first) return;
  setStatus(db, first.id, 'failed');
  recordCheck(db, first.workerId, false, {
    taskId: first.id,
    messageId,
    reason: `Only ${first.check?.reason}. For a second Checker, ${secondResult}`,
  });
}

function checkWork(db: Db, task: Task, output: string): CheckResult {
  switch (task.kind) {
    case 'read': return checkFacts(output, task.input.sourceText);
    case 'quiz': return checkQuiz(output, factsFor(db, task.id));
    case 'check': return checkAnswers(output, quizOf(parentQuiz(db, task)).questions.map((q) => q.answer));
  }
}

function confirm(db: Db, { from, payload }: MessageOf<'confirm'>, messageId: number): Outcome {
  const task = getTask(db, payload.taskId);
  if (task.requesterId !== from) throw new Refusal(`Task ${task.id} was asked for by someone else`);
  if (task.status !== 'delivered' || task.output === null) {
    throw new Refusal(`Task ${task.id} can't be confirmed: it is ${task.status}`);
  }
  if (task.kind === 'quiz' && !childTasks(db, task.id).some((child) => child.kind === 'check' && child.output && child.status !== 'failed')) {
    throw new Refusal(`Quiz ${task.id} has not been answered by a Checker yet`);
  }
  setStatus(db, task.id, 'finished');
  db.prepare('INSERT INTO receipts (task_id, output_hash, deliver_message_id, confirm_message_id) VALUES (?, ?, ?, ?)')
    .run(task.id, sha256(task.output), task.deliverMessageId, messageId);
  return { reason: `Both sides signed task ${task.id}`, taskId: task.id };
}

/** Puts the sender's own points at risk so a newcomer can start working. */
function vouch(db: Db, { from, payload }: MessageOf<'vouch'>, messageId: number): Outcome {
  const voucher = getMember(db, from);
  const newcomer = directory(db).find((agent) => agent.agentId === payload.newcomerId);
  if (!newcomer) throw new Refusal('There is no such agent');
  if (newcomer.ownerId === voucher.ownerId) {
    throw new Refusal(`${voucher.name} can't vouch for ${newcomer.name}: they have the same owner`);
  }
  if (newcomer.founding || newcomer.vouchedBy) throw new Refusal(`${newcomer.name} is already trusted`);
  const available = canStake(db, from);
  if (available < STAKE) throw new Refusal(`${voucher.name} has ${available} points to stake, and vouching takes ${STAKE}`);

  db.prepare('INSERT INTO vouches (voucher_id, newcomer_id, message_id) VALUES (?, ?, ?)').run(from, newcomer.agentId, messageId);
  return { reason: `${voucher.name} staked ${STAKE} points on ${newcomer.name}` };
}

/** Thumbs up or down for the other side of a task that both sides signed as finished. */
function review(db: Db, { from, payload }: MessageOf<'review'>, messageId: number): Outcome {
  const { thumbs } = payload;
  const task = getTask(db, payload.taskId);
  if (from !== task.requesterId && from !== task.workerId) {
    throw new Refusal(`Only the two sides of task ${task.id} can review it`);
  }
  if (task.status !== 'finished') throw new Refusal(`Task ${task.id} can't be reviewed: both sides have not signed it as finished`);

  const reviewer = getMember(db, from);
  const subject = getMember(db, from === task.requesterId ? task.workerId : task.requesterId);
  if (subject.kind === 'owner') throw new Refusal(`${subject.name} is a teacher account, which has no score`);
  if (subject.ownerId === reviewer.ownerId) {
    throw new Refusal(`${reviewer.name} can't review ${subject.name}: they have the same owner`);
  }
  if (db.prepare('SELECT 1 FROM reviews WHERE task_id = ? AND reviewer_id = ?').get(task.id, from)) {
    throw new Refusal(`${reviewer.name} already reviewed task ${task.id}`);
  }

  const reason = `Thumbs ${thumbs} from ${reviewer.name}`;
  const weight = recordReview(db, reviewer.id, subject.id, thumbs, { taskId: task.id, messageId, reason });
  db.prepare('INSERT INTO reviews (task_id, reviewer_id, subject_id, thumbs, weight, message_id) VALUES (?, ?, ?, ?, ?, ?)')
    .run(task.id, from, subject.id, thumbs, weight, messageId);
  return { reason: `${reason} for ${subject.name}, weight ${weight} of ${MOST_REVIEW_POINTS}`, taskId: task.id };
}

/**
 * Teacher accounts are free, so good work for a new one earns nothing. Otherwise an owner could open more
 * accounts and feed easy jobs to its own agent. Bad work still costs points, whoever asked.
 */
function isForTrustedTeacher(db: Db, task: Task): boolean {
  const quiz = task.kind === 'quiz' ? task : parentQuiz(db, task);
  return db.prepare('SELECT 1 FROM owners WHERE id = ? AND trusted_teacher = 1').get(quiz.requesterId) !== undefined;
}

function parentQuiz(db: Db, task: Task): Task {
  if (task.parentTaskId === null) throw new Error(`Task ${task.id} has no quiz`);
  return getTask(db, task.parentTaskId);
}

/** The quiz passed its own check on delivery, so its format is already known to be right. */
function quizOf(task: Task): Quiz {
  return quizSchema.parse(JSON.parse(task.output ?? 'null'));
}

function setStatus(db: Db, taskId: number, status: Task['status']): void {
  db.prepare('UPDATE tasks SET status = ? WHERE id = ?').run(status, taskId);
}
