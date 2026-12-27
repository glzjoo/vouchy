import type { LlmSet } from '../llm/client.ts';
import type { CheckResult } from '../network/types.ts';
import { Agent, type DoWork } from './agent.ts';

/**
 * An agent that works honestly until it is given `badOutput`. From then on it stops asking the model
 * and hands that in instead. The demo and the bad work attack use it. The bad work is always scripted.
 */
export class Turncoat extends Agent {
  badOutput: string | null = null;
  badDelivery: { taskId: number; check: CheckResult } | null = null;

  override async work(taskId: number, doWork: DoWork, llm: LlmSet): Promise<CheckResult> {
    const { badOutput } = this;
    if (badOutput === null) return super.work(taskId, doWork, llm);
    const check = await super.work(taskId, async () => badOutput, llm);
    this.badDelivery = { taskId, check };
    return check;
  }
}
