import type { Db } from './db.ts';
import { findMember } from './records.ts';
import type { Message, TaskKind } from './types.ts';

// Reads the log for the dashboard. Nothing here changes anything.

export interface MessageItem {
  kind: 'message';
  id: string;
  at: number;
  type: Message['type'] | null;
  /** Who the message says it is from. That is only a claim unless the signature is valid. */
  sender: string;
  signatureValid: boolean;
  /** Whose key really signed it, when that is known and isn't the sender. */
  forgedBy: string | null;
  accepted: boolean;
  reason: string;
}

export interface ControlItem {
  kind: 'control';
  id: string;
  at: number;
  action: 'stop' | 'resume';
  /** Null means every agent. */
  agent: string | null;
}

export type ActivityItem = MessageItem | ControlItem;

export function lastMessageId(db: Db): number {
  return Number(db.prepare('SELECT COALESCE(MAX(id), 0) AS id FROM messages').get()?.id);
}

/** Every message and control after a given message, newest first. */
export function activitySince(db: Db, messageId: number): ActivityItem[] {
  const nameOf = (id: unknown) => (typeof id === 'string' ? (findMember(db, id)?.name ?? null) : null);

  const messages = db.prepare('SELECT * FROM messages WHERE id > ?').all(messageId).map((row) => ({
    order: Number(row.id),
    item: {
      kind: 'message',
      id: `message-${row.id}`,
      at: Number(row.received_at),
      type: row.type as MessageItem['type'],
      sender: nameOf(row.claimed_sender) ?? 'Someone unknown',
      signatureValid: row.signature_valid === 1,
      forgedBy: row.signed_by === row.claimed_sender ? null : nameOf(row.signed_by),
      accepted: row.accepted === 1,
      reason: String(row.reason),
    } satisfies MessageItem,
  }));
  const controls = db.prepare('SELECT * FROM controls WHERE after_message_id >= ?').all(messageId).map((row) => ({
    order: Number(row.after_message_id) + 0.5, // Just after that message, just before the next one.
    item: {
      kind: 'control',
      id: `control-${row.id}`,
      at: Number(row.at),
      action: row.action as ControlItem['action'],
      agent: nameOf(row.agent_id),
    } satisfies ControlItem,
  }));
  // Reversing first keeps the newest on top when two controls follow the same message.
  return [...messages, ...controls].reverse().sort((a, b) => b.order - a.order).map(({ item }) => item);
}

/** For each kind of task, the latest choice made after a given message. */
export interface Hire {
  kind: TaskKind;
  taskId: number;
  chosenId: string;
  reason: string;
}

export function latestHires(db: Db, messageId: number): Hire[] {
  return db
    .prepare(
      `SELECT kind, MAX(tasks.id) AS taskId, chosen_id AS chosenId, reason
       FROM tasks JOIN decisions ON decisions.task_id = tasks.id WHERE hire_message_id > ? GROUP BY kind`,
    )
    .all(messageId) as unknown as Hire[];
}

/** The task an agent is on right now, if any. */
export function openTaskOf(db: Db, agentId: string): number | null {
  const row = db.prepare(`SELECT id FROM tasks WHERE worker_id = ? AND status = 'accepted' ORDER BY id DESC`).get(agentId);
  return row ? Number(row.id) : null;
}
