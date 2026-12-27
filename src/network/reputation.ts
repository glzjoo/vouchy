import type { Db } from './db.ts';
import type { ReputationEvent } from './types.ts';

// The reputation rule. No model and no agent can call this file.
// Every point value lives here.
export const PASSED_CHECK = 10;
export const FAILED_CHECK = -30;
export const SIGNED_AS_SOMEONE_ELSE = -30;
/** What an agent puts at risk when it vouches for a newcomer. */
export const STAKE = 15;
/** A review is worth 1 point for every 20 its author has earned, and never more than 2. */
export const EARNED_PER_REVIEW_POINT = 20;
export const MOST_REVIEW_POINTS = 2;

/** Why a score changed, and the signed message that caused it. */
export interface Cause {
  taskId: number | null;
  messageId: number;
  reason: string;
}

export function recordCheck(db: Db, agentId: string, passed: boolean, cause: Cause): void {
  if (passed) addEvent(db, agentId, PASSED_CHECK, 'check', cause);
  else punish(db, agentId, FAILED_CHECK, 'check', cause);
}

export function recordImpersonation(db: Db, agentId: string, cause: Cause): void {
  punish(db, agentId, SIGNED_AS_SOMEONE_ELSE, 'impersonation', cause);
}

/** Returns how many points the review was worth. From a new account, that is 0. */
export function recordReview(db: Db, reviewerId: string, subjectId: string, thumbs: 'up' | 'down', cause: Cause): number {
  const weight = reviewWeight(earned(db, reviewerId));
  if (weight > 0) addEvent(db, subjectId, thumbs === 'up' ? weight : -weight, 'review', cause);
  return weight;
}

export function reviewWeight(pointsEarned: number): number {
  const weight = Math.floor(pointsEarned / EARNED_PER_REVIEW_POINT);
  return Math.max(0, Math.min(weight, MOST_REVIEW_POINTS));
}

/** Points an agent could still put at risk: what it has earned, minus what is already staked. */
export function canStake(db: Db, agentId: string): number {
  const row = db.prepare(`SELECT COUNT(*) AS open FROM vouches WHERE voucher_id = ? AND status = 'open'`).get(agentId);
  return earned(db, agentId) - STAKE * Number(row?.open);
}

/** The score without reviews, so praise can never become a stake or make a review heavier. */
function earned(db: Db, agentId: string): number {
  const row = db
    .prepare(`SELECT COALESCE(SUM(points), 0) AS earned FROM reputation_events WHERE agent_id = ? AND kind != 'review'`)
    .get(agentId);
  return Number(row?.earned);
}

export function scoreOf(db: Db, agentId: string): number {
  const row = db.prepare('SELECT COALESCE(SUM(points), 0) AS score FROM reputation_events WHERE agent_id = ?').get(agentId);
  return Number(row?.score);
}

export function eventsOf(db: Db, agentId: string): ReputationEvent[] {
  return db
    .prepare('SELECT points, kind, reason, task_id AS taskId FROM reputation_events WHERE agent_id = ? ORDER BY id')
    .all(agentId) as unknown as ReputationEvent[];
}

/** Takes points away. If someone vouched for this agent, they lose their stake and the vouch ends. */
function punish(db: Db, agentId: string, points: number, kind: 'check' | 'impersonation', cause: Cause): void {
  addEvent(db, agentId, points, kind, cause);
  const vouch = db
    .prepare(
      `SELECT vouches.id, voucher_id, agents.name FROM vouches JOIN agents ON agents.id = newcomer_id
       WHERE newcomer_id = ? AND vouches.status = 'open'`,
    )
    .get(agentId);
  if (!vouch) return;
  db.prepare(`UPDATE vouches SET status = 'lost' WHERE id = ?`).run(Number(vouch.id));
  const reason = `Lost its stake on ${vouch.name}, which lost points`;
  addEvent(db, String(vouch.voucher_id), -STAKE, 'vouch', { ...cause, reason });
}

function addEvent(db: Db, agentId: string, points: number, kind: ReputationEvent['kind'], cause: Cause): void {
  db.prepare('INSERT INTO reputation_events (agent_id, points, kind, reason, task_id, message_id) VALUES (?, ?, ?, ?, ?, ?)')
    .run(agentId, points, kind, cause.reason, cause.taskId, cause.messageId);
}
