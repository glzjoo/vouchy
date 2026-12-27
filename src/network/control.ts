import type { Db } from './db.ts';
import { getMember, Refusal } from './records.ts';

// A person's controls. No signed message can reach this file, so no agent can stop, or un-stop, anyone.

/** The door refuses everything from a stopped agent. The task it was doing can't be handed in any more. */
export function stopAgent(db: Db, now: number, agentId: string): void {
  setStatus(db, agentId, 'stopped');
  db.prepare(`UPDATE tasks SET status = 'stopped' WHERE worker_id = ? AND status IN ('hired', 'accepted')`).run(agentId);
  log(db, now, 'stop', agentId);
}

/** Lets an agent work again. A task that was stopped stays stopped. */
export function resumeAgent(db: Db, now: number, agentId: string): void {
  setStatus(db, agentId, 'active');
  log(db, now, 'resume', agentId);
}

export function stopAllAgents(db: Db, now: number): void {
  db.exec(`UPDATE agents SET status = 'stopped'`);
  db.exec(`UPDATE tasks SET status = 'stopped' WHERE status IN ('hired', 'accepted')`);
  log(db, now, 'stop', null);
}

function setStatus(db: Db, agentId: string, status: 'active' | 'stopped'): void {
  if (getMember(db, agentId).kind !== 'agent') throw new Refusal('Only agents can be stopped or resumed');
  db.prepare('UPDATE agents SET status = ? WHERE id = ?').run(status, agentId);
}

/** `after_message_id` keeps the order exact when a control and a message share the same millisecond. */
function log(db: Db, now: number, action: 'stop' | 'resume', agentId: string | null): void {
  db.prepare('INSERT INTO controls (at, action, agent_id, after_message_id) VALUES (?, ?, ?, (SELECT COALESCE(MAX(id), 0) FROM messages))')
    .run(now, action, agentId);
}
