import { randomBytes } from 'node:crypto';
import { signText, type Keys } from '../network/crypto.ts';
import { discover } from '../network/discovery.ts';
import type { CheckResult, Decision, Envelope, Message, MessageOf, Need, Network, Result, WorkInput } from '../network/types.ts';
import type { LlmClient, LlmSet } from '../llm/client.ts';

/** How one kind of agent does its work: reads the input, returns JSON text. */
export type DoWork = (llm: LlmClient, input: WorkInput) => Promise<string>;

/** A member of the network. It holds one key and can only act by sending signed messages. */
export class Agent {
  readonly name: string;
  readonly id: string;
  readonly #keys: Keys;
  readonly #network: Network;

  constructor(name: string, keys: Keys, network: Network) {
    this.name = name;
    this.id = keys.id;
    this.#keys = keys;
    this.#network = network;
  }

  get publicKey(): string {
    return this.#keys.publicKey;
  }

  /** Signs a message and hands it to the door. Returns the door's answer, accepted or refused. */
  send<Type extends Message['type']>(type: Type, payload: MessageOf<Type>['payload']): Result {
    const body = JSON.stringify({ from: this.id, type, nonce: randomBytes(16).toString('hex'), sentAt: Date.now(), payload });
    const envelope: Envelope = { body, signature: signText(body, this.#keys.privateKey) };
    return this.#network.receive(envelope);
  }

  /** Looks for the best partner for a job. `chosenId` is null when nobody can take it. */
  findPartner(need: Need): Decision {
    return discover(this.#network.directory(), need.kind, this.#network.jobSoFar(this.id, need));
  }

  /** Finds the best partner for a job and hires it. No person is involved. */
  hire(need: Need): { taskId: number; workerId: string } {
    const { chosenId, reason } = this.findPartner(need);
    if (!chosenId) throw new Error(`${this.name} found nobody for the ${need.kind} task. ${reason}`);
    const { taskId } = this.#mustSend('hire', { workerId: chosenId, need });
    if (taskId === undefined) throw new Error('The network accepted a hire without creating a task');
    return { taskId, workerId: chosenId };
  }

  accept(taskId: number): void {
    this.#mustSend('accept', { taskId });
  }

  /** Reads the task from the network, does it with the model named in its own profile, and delivers the result. */
  async work(taskId: number, doWork: DoWork, llm: LlmSet): Promise<CheckResult> {
    const profile = this.#network.directory().find((entry) => entry.agentId === this.id);
    if (!profile) throw new Error(`${this.name} is not registered`);
    const { provider, model } = profile.runsOn;
    const output = await doWork(llm.clientFor(profile.runsOn), this.#network.task(this.id, taskId).input);
    const { check } = this.#mustSend('deliver', { taskId, output, madeWith: { provider, model } });
    if (!check) throw new Error('The network accepted a delivery without checking it');
    return check;
  }

  confirm(taskId: number): void {
    this.#mustSend('confirm', { taskId });
  }

  #mustSend<Type extends Message['type']>(type: Type, payload: MessageOf<Type>['payload']): Result {
    const result = this.send(type, payload);
    if (!result.accepted) throw new Error(`The network refused ${this.name}'s "${type}" message: ${result.reason}`);
    return result;
  }
}

const ATTEMPTS = 3;

/**
 * Asks the model, checks the answer the way the network will, and tries again if it fails.
 * After the last attempt the answer is handed in anyway, and the agent takes the loss.
 */
export async function askUntilGood(
  llm: LlmClient,
  prompt: string,
  schema: object,
  check: (output: string) => CheckResult,
): Promise<string> {
  let output = await llm.complete(prompt, schema);
  for (let attempt = 2; attempt <= ATTEMPTS; attempt++) {
    const { verdict, reason } = check(output);
    if (verdict === 'passed') break;
    output = await llm.complete(`${prompt}\n\nThis is attempt ${attempt}. The last answer was refused: ${reason}.`, schema);
  }
  return output;
}
