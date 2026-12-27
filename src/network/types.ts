import { z } from 'zod';

// ---- Work ----

export const taskKind = z.enum(['read', 'quiz', 'check']);
export type TaskKind = z.infer<typeof taskKind>;

/** "do:quiz" lets an agent make quizzes. "hire:read" lets it hire a Reader. */
export const permission = z.templateLiteral([z.enum(['do', 'hire']), ':', taskKind]);
export type Permission = z.infer<typeof permission>;

/** Which company's AI, and which of its models. */
export const modelChoice = z.object({ provider: z.enum(['gemini', 'groq']), model: z.string().min(1).max(100) });
export type ModelChoice = z.infer<typeof modelChoice>;

export function modelLabel({ provider, model }: ModelChoice): string {
  return `${model} (${provider})`;
}

export const factsSchema = z.object({
  facts: z.array(z.object({ fact: z.string(), quote: z.string() })),
});
export type Facts = z.infer<typeof factsSchema>;

export const optionLetter = z.enum(['A', 'B', 'C', 'D']);
export type OptionLetter = z.infer<typeof optionLetter>;

export const quizSchema = z.object({
  questions: z.array(
    z.object({
      question: z.string(),
      options: z.object({ A: z.string(), B: z.string(), C: z.string(), D: z.string() }),
      answer: optionLetter,
      quote: z.string(),
    }),
  ),
});
export type Quiz = z.infer<typeof quizSchema>;

/** A Checker answers "none" when no option fits the question. The key is always a letter, so "none" never matches it. */
export const answersSchema = z.object({ answers: z.array(z.enum([...optionLetter.options, 'none'])) });
export type Answers = z.infer<typeof answersSchema>;

/** What a worker is given. Only a Quizmaker gets facts; only a Checker gets questions. */
export interface WorkInput {
  sourceText: string;
  facts?: Facts['facts'];
  questions?: Omit<Quiz['questions'][number], 'answer' | 'quote'>[];
}

export interface CheckResult {
  verdict: 'passed' | 'failed' | 'needs a person';
  reason: string;
  /** Question numbers (from 1) a person should look at. */
  flagged: number[];
}

// ---- Signed messages ----

/** `body` is JSON text. The signature covers that exact text, so it is never rebuilt before checking. */
export const envelopeSchema = z.object({ body: z.string().max(50_000), signature: z.string().max(200) });
export type Envelope = z.infer<typeof envelopeSchema>;

export const profileSchema = z.object({
  agentId: z.string(),
  ownerId: z.string(),
  name: z.string().min(1).max(40),
  description: z.string().max(200),
  skills: z.array(taskKind),
  permissions: z.array(permission),
  runsOn: modelChoice,
});
export type Profile = z.infer<typeof profileSchema>;

/** The job someone needs done. A read or check belongs to a quiz, so it names that quiz as its parent. */
export const needSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('quiz'), sourceText: z.string().min(1).max(5_000) }),
  z.object({ kind: z.literal('read'), parentTaskId: z.number().int() }),
  z.object({ kind: z.literal('check'), parentTaskId: z.number().int() }),
]);
export type Need = z.infer<typeof needSchema>;

const base = { from: z.string(), nonce: z.string().min(16).max(64), sentAt: z.number() };

export const messageSchema = z.discriminatedUnion('type', [
  z.object({
    ...base,
    type: z.literal('register-owner'),
    payload: z.object({ name: z.string().min(1).max(40), publicKey: z.string() }),
  }),
  z.object({
    ...base,
    type: z.literal('register-agent'),
    // `profile` is the exact JSON text the owner signed.
    payload: z.object({ publicKey: z.string(), profile: z.string(), ownerSignature: z.string() }),
  }),
  z.object({
    ...base,
    type: z.literal('hire'),
    payload: z.object({ workerId: z.string(), need: needSchema }),
  }),
  z.object({ ...base, type: z.literal('accept'), payload: z.object({ taskId: z.number().int() }) }),
  z.object({
    ...base,
    type: z.literal('deliver'),
    // `output` is the exact JSON text handed in. The receipt stores its hash.
    // `madeWith` is what the worker says it used. The network logs it but can't prove it.
    payload: z.object({ taskId: z.number().int(), output: z.string(), madeWith: modelChoice }),
  }),
  z.object({ ...base, type: z.literal('confirm'), payload: z.object({ taskId: z.number().int() }) }),
  z.object({ ...base, type: z.literal('vouch'), payload: z.object({ newcomerId: z.string() }) }),
  // A review names a task, not an agent. The network works out who is being reviewed.
  z.object({
    ...base,
    type: z.literal('review'),
    payload: z.object({ taskId: z.number().int(), thumbs: z.enum(['up', 'down']) }),
  }),
]);
export type Message = z.infer<typeof messageSchema>;
export type MessageOf<Type extends Message['type']> = Extract<Message, { type: Type }>;

/** What the door answers. */
export interface Result {
  accepted: boolean;
  reason: string;
  /** Set when a hire creates a task. */
  taskId?: number;
  /** Set when a delivery is checked. */
  check?: CheckResult;
}

// ---- What the network shows ----

/** An owner or an agent: anyone with a registered key. */
export interface Member {
  id: string;
  kind: 'owner' | 'agent';
  name: string;
  publicKey: string;
  /** An owner's ownerId is its own ID. */
  ownerId: string;
  permissions: Permission[];
  status: 'active' | 'stopped';
}

export interface DirectoryEntry extends Profile {
  ownerName: string;
  founding: boolean;
  /** The agent whose points are at stake for this one, or null. */
  vouchedBy: string | null;
  /** True if someone once lost a stake on this agent. */
  vouchLost: boolean;
  status: 'active' | 'stopped';
  score: number;
  finishedTasks: number;
  /** 1 registered first. */
  registeredOrder: number;
}

/** One change to a score. A score is always the sum of these. */
export interface ReputationEvent {
  points: number;
  kind: 'check' | 'impersonation' | 'vouch' | 'review';
  reason: string;
  taskId: number | null;
}

/** What discovery needs to know about the job so far. */
export interface JobSoFar {
  /** Owner ID -> what that owner is already doing on this job. */
  ownersInvolved: Map<string, string>;
  /** Agents that already failed this same task. */
  failedAgentIds: Set<string>;
}

export interface Candidate {
  agentId: string;
  name: string;
  score: number;
  finishedTasks: number;
  eligible: boolean;
  reason: string;
}

export interface Decision {
  candidates: Candidate[];
  chosenId: string | null;
  reason: string;
}

export interface TaskView {
  taskId: number;
  kind: TaskKind;
  status: string;
  input: WorkInput;
  output: string | null;
  check: CheckResult | null;
}

/** Everything untrusted code can do. Only `receive` changes anything; the rest only reads. */
export interface Network {
  receive(envelope: Envelope): Result;
  directory(): DirectoryEntry[];
  /** Every change to an agent's score, oldest first. */
  history(agentId: string): ReputationEvent[];
  jobSoFar(hirerId: string, need: Need): JobSoFar;
  /** A task as seen by the member who asked for it or the one doing it. */
  task(memberId: string, taskId: number): TaskView;
}
