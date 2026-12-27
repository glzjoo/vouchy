import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LlmSet } from '../llm/client.ts';
import { resumeAgent, stopAgent, stopAllAgents } from './control.ts';
import { keysFromPem, makeKeys, type Keys } from './crypto.ts';
import { openDb, type Db } from './db.ts';
import { receive } from './door.ts';
import { directory, jobSoFar, viewTask } from './records.ts';
import { eventsOf } from './reputation.ts';
import type { Network } from './types.ts';

/** One complete, separate network. Nothing is global, so several can run side by side. */
export interface World {
  db: Db;
  /** The model client for each kind of work. */
  llm: LlmSet;
  /** The only part agents get to touch. */
  network: Network;
  keysFor(name: string): Keys;
  /** Marks the members everyone trusts from the start. No message can do this. */
  markFounding(agentId: string): void;
  /** Marks a teacher whose jobs can earn points. No message can do this, because anyone can make a teacher account. */
  markTrustedTeacher(ownerId: string): void;
  /** A person's controls. No message can do these either. */
  stop(agentId: string): void;
  resume(agentId: string): void;
  stopAll(): void;
}

export interface WorldOptions {
  llm: LlmSet;
  /** ':memory:' by default. */
  dbPath?: string;
  /** Where to keep private keys between runs. Without it, keys last as long as the world. */
  keysFolder?: string;
  clock?: () => number;
}

export function createWorld({ llm, dbPath = ':memory:', keysFolder, clock = Date.now }: WorldOptions): World {
  const db = openDb(dbPath);
  const keys = new Map<string, Keys>();

  return {
    db,
    llm,
    network: {
      receive: (envelope) => receive(db, clock(), envelope),
      directory: () => directory(db),
      history: (agentId) => eventsOf(db, agentId),
      jobSoFar: (hirerId, need) => jobSoFar(db, hirerId, need),
      task: (memberId, taskId) => viewTask(db, memberId, taskId),
    },
    keysFor(name) {
      const known = keys.get(name) ?? (keysFolder ? keysFromFolder(keysFolder, name) : makeKeys());
      keys.set(name, known);
      return known;
    },
    markFounding: (agentId) => {
      db.prepare('UPDATE agents SET founding = 1 WHERE id = ?').run(agentId);
    },
    markTrustedTeacher: (ownerId) => {
      db.prepare('UPDATE owners SET trusted_teacher = 1 WHERE id = ?').run(ownerId);
    },
    stop: (agentId) => stopAgent(db, clock(), agentId),
    resume: (agentId) => resumeAgent(db, clock(), agentId),
    stopAll: () => stopAllAgents(db, clock()),
  };
}

function keysFromFolder(folder: string, name: string): Keys {
  const path = join(folder, `${name.toLowerCase().replaceAll(' ', '-')}.pem`);
  if (existsSync(path)) return keysFromPem(readFileSync(path, 'utf8'));
  const keys = makeKeys();
  mkdirSync(folder, { recursive: true });
  writeFileSync(path, keys.privateKey, { mode: 0o600 });
  return keys;
}
