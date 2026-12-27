import { DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;

/** Opens the database and creates its tables. Pass ':memory:' for one that disappears on close. */
export function openDb(path: string): Db {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA foreign_keys = ON;

    -- Every message that reached the door, accepted or refused, exactly as it was sent.
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY,
      received_at INTEGER NOT NULL,
      body TEXT NOT NULL,
      signature TEXT NOT NULL,
      claimed_sender TEXT,
      type TEXT,
      nonce TEXT,
      signature_valid INTEGER NOT NULL,
      signed_by TEXT,                 -- whose key really made the signature, if it is a known one
      accepted INTEGER NOT NULL,
      reason TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS owners (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      public_key TEXT NOT NULL,
      trusted_teacher INTEGER NOT NULL DEFAULT 0, -- only jobs from a trusted teacher earn points
      message_id INTEGER NOT NULL REFERENCES messages(id)
    );

    CREATE TABLE IF NOT EXISTS agents (
      id TEXT PRIMARY KEY,
      registered_order INTEGER NOT NULL UNIQUE,
      owner_id TEXT NOT NULL REFERENCES owners(id),
      name TEXT NOT NULL UNIQUE,
      public_key TEXT NOT NULL,
      profile TEXT NOT NULL,          -- the exact text the owner signed
      owner_signature TEXT NOT NULL,
      founding INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'stopped')),
      message_id INTEGER NOT NULL REFERENCES messages(id)
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('read', 'quiz', 'check')),
      parent_task_id INTEGER REFERENCES tasks(id),
      requester_id TEXT NOT NULL,
      worker_id TEXT NOT NULL REFERENCES agents(id),
      input TEXT NOT NULL,
      output TEXT,
      status TEXT NOT NULL CHECK (status IN ('hired', 'accepted', 'delivered', 'failed', 'finished', 'stopped')),
      check_result TEXT,
      hire_message_id INTEGER NOT NULL REFERENCES messages(id),
      deliver_message_id INTEGER REFERENCES messages(id)
    );

    -- Who was considered for a task, who was chosen, and why.
    CREATE TABLE IF NOT EXISTS decisions (
      task_id INTEGER PRIMARY KEY REFERENCES tasks(id),
      hirer_id TEXT NOT NULL,
      chosen_id TEXT NOT NULL,
      candidates TEXT NOT NULL,
      reason TEXT NOT NULL
    );

    -- Finished work that both sides signed: the worker's delivery and the requester's confirmation.
    CREATE TABLE IF NOT EXISTS receipts (
      task_id INTEGER PRIMARY KEY REFERENCES tasks(id),
      output_hash TEXT NOT NULL,
      deliver_message_id INTEGER NOT NULL REFERENCES messages(id),
      confirm_message_id INTEGER NOT NULL REFERENCES messages(id)
    );

    -- An agent stakes points on a newcomer. The stake is lost the first time the newcomer loses points.
    CREATE TABLE IF NOT EXISTS vouches (
      id INTEGER PRIMARY KEY,
      voucher_id TEXT NOT NULL REFERENCES agents(id),
      newcomer_id TEXT NOT NULL REFERENCES agents(id),
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'lost')),
      message_id INTEGER NOT NULL REFERENCES messages(id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS one_open_vouch ON vouches (newcomer_id) WHERE status = 'open';

    -- One review per side per finished task.
    CREATE TABLE IF NOT EXISTS reviews (
      task_id INTEGER NOT NULL REFERENCES receipts(task_id),
      reviewer_id TEXT NOT NULL,
      subject_id TEXT NOT NULL REFERENCES agents(id),
      thumbs TEXT NOT NULL CHECK (thumbs IN ('up', 'down')),
      weight INTEGER NOT NULL,
      message_id INTEGER NOT NULL REFERENCES messages(id),
      PRIMARY KEY (task_id, reviewer_id)
    );

    -- A score is never stored. It is always the sum of these.
    CREATE TABLE IF NOT EXISTS reputation_events (
      id INTEGER PRIMARY KEY,
      agent_id TEXT NOT NULL REFERENCES agents(id),
      points INTEGER NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('check', 'impersonation', 'vouch', 'review')),
      reason TEXT NOT NULL,
      task_id INTEGER REFERENCES tasks(id),
      message_id INTEGER NOT NULL REFERENCES messages(id)  -- the message that caused it
    );

    -- What a person did. A NULL agent means every agent at once.
    CREATE TABLE IF NOT EXISTS controls (
      id INTEGER PRIMARY KEY,
      at INTEGER NOT NULL,
      action TEXT NOT NULL CHECK (action IN ('stop', 'resume')),
      agent_id TEXT REFERENCES agents(id),
      after_message_id INTEGER NOT NULL
    );
  `);
  return db;
}
