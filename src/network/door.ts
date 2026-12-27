import { perform } from './actions.ts';
import { idFromPublicKey, verifyText } from './crypto.ts';
import type { Db } from './db.ts';
import { findMember, findSigner, getTask, Refusal } from './records.ts';
import { recordImpersonation } from './reputation.ts';
import { envelopeSchema, messageSchema, type Envelope, type Member, type Message, type Permission, type Result } from './types.ts';

const MAX_AGE_MS = 2 * 60 * 1000;

/**
 * The signed door: the only way an agent, a teacher account or an attacker can change anything.
 * The checks run in this order, and every result is logged with its reason.
 */
export function receive(db: Db, now: number, envelope: Envelope): Result {
  const message = readMessage(envelope);
  let signatureValid = false;
  let forger: Member | null = null;

  try {
    if (!message) throw new Refusal('The message is not in the agreed format');

    // 1. Who does this claim to be from?
    const sender = findMember(db, message.from) ?? newcomer(message);
    if (!sender) throw new Refusal('The sender is not registered');

    // 2. Did that member really sign this exact text? Nothing in it is trusted before this.
    signatureValid = verifyText(envelope.body, envelope.signature, sender.publicKey);
    if (!signatureValid) {
      forger = findSigner(db, envelope);
      throw new Refusal(`The signature does not match ${sender.name}'s key${forger ? `. It was made with ${forger.name}'s key` : ''}`);
    }

    // 3. Is it recent?
    if (Math.abs(now - message.sentAt) > MAX_AGE_MS) throw new Refusal('The message was not sent within the last 2 minutes');

    // 4. Is it new, or a copy?
    if (nonceUsed(db, message)) throw new Refusal('This message was already used');

    // 5. Has a person stopped the sender?
    if (sender.status === 'stopped') throw new Refusal(`A person has stopped ${sender.name}`);

    // 6. Is the sender allowed to do this?
    const needed = permissionNeeded(db, message);
    if (needed && !sender.permissions.includes(needed)) {
      throw new Refusal(`${sender.name} does not have the permission "${needed}"`);
    }

    // 7. The action's own rules. If one is broken, everything it did is undone.
    return inTransaction(db, () => {
      const messageId = log(db, now, envelope, message, { signatureValid, signedBy: sender.id, accepted: true, reason: '' });
      const outcome = perform(db, message, messageId);
      db.prepare('UPDATE messages SET reason = ? WHERE id = ?').run(outcome.reason, messageId);
      return { accepted: true, ...outcome };
    });
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    const { message: reason } = error;
    inTransaction(db, () => {
      // Someone else could resend the same forged message, so it is only punished once.
      const caughtBefore = forger !== null && alreadyCaught(db, envelope, forger);
      const signedBy = signatureValid ? (message?.from ?? null) : (forger?.id ?? null);
      const messageId = log(db, now, envelope, message, { signatureValid, signedBy, accepted: false, reason });
      if (forger && !caughtBefore) recordImpersonation(db, forger.id, { taskId: null, messageId, reason: 'Signed a message as someone else' });
    });
    return { accepted: false, reason };
  }
}

function readMessage(envelope: Envelope): Message | null {
  if (!envelopeSchema.safeParse(envelope).success) return null;
  try {
    return messageSchema.safeParse(JSON.parse(envelope.body)).data ?? null;
  } catch {
    return null;
  }
}

/**
 * Registration is the one time the sender isn't known yet, so the key comes from the message itself.
 * The ID must be the hash of that key. The signature check then proves the sender holds it.
 */
function newcomer(message: Message): Member | null {
  if (message.type !== 'register-owner' && message.type !== 'register-agent') return null;
  const { publicKey } = message.payload;
  if (idFromPublicKey(publicKey) !== message.from) throw new Refusal('The ID does not belong to this key');
  const kind = message.type === 'register-owner' ? 'owner' : 'agent';
  return { id: message.from, kind, name: 'the new member', publicKey, ownerId: message.from, permissions: [], status: 'active' };
}

function permissionNeeded(db: Db, message: Message): Permission | null {
  switch (message.type) {
    case 'register-owner':
    case 'register-agent':
    case 'vouch': // These two are limited by what the sender has earned and done, not by its profile.
    case 'review':
      return null;
    case 'hire':
      return `hire:${message.payload.need.kind}`;
    case 'accept':
    case 'deliver':
      return `do:${getTask(db, message.payload.taskId).kind}`;
    case 'confirm':
      return `hire:${getTask(db, message.payload.taskId).kind}`;
  }
}

/** Only messages with a valid signature count, so a forger can't use up someone else's nonce. */
function nonceUsed(db: Db, message: Message): boolean {
  return db.prepare('SELECT 1 FROM messages WHERE claimed_sender = ? AND nonce = ? AND signature_valid = 1')
    .get(message.from, message.nonce) !== undefined;
}

function alreadyCaught(db: Db, { body }: Envelope, forger: Member): boolean {
  return db.prepare('SELECT 1 FROM messages WHERE body = ? AND signed_by = ?').get(body, forger.id) !== undefined;
}

/** Either everything in `work` is saved, or nothing is. */
function inTransaction<T>(db: Db, work: () => T): T {
  db.exec('BEGIN');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function log(
  db: Db,
  now: number,
  envelope: Envelope,
  message: Message | null,
  result: { signatureValid: boolean; signedBy: string | null; accepted: boolean; reason: string },
): number {
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO messages (received_at, body, signature, claimed_sender, type, nonce, signature_valid, signed_by, accepted, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      now,
      String(envelope.body),
      String(envelope.signature),
      message?.from ?? null,
      message?.type ?? null,
      message?.nonce ?? null,
      Number(result.signatureValid),
      result.signedBy,
      Number(result.accepted),
      result.reason,
    );
  return Number(lastInsertRowid);
}
