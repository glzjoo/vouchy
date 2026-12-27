import { Refusal } from './network/records.ts';
import { isAttackName } from './run-attack.ts';
import type { Stage } from './stage.ts';

/** Every button on the dashboard, by its address. The local server and the online copy both use this list. */
export async function pressButton(stage: Stage, address: string): Promise<void> {
  if (address === 'start') return stage.startTask();
  if (address === 'stop-all') return stage.stopAll();
  if (address === 'reset') return stage.reset();

  const [kind, name = '', action] = address.split('/');
  if (kind === 'attacks' && action === undefined) {
    if (!isAttackName(name)) throw new Refusal(`There is no attack called "${name}"`);
    return stage.startAttack(name);
  }
  if (kind === 'agents' && action === 'stop') return stage.stop(name);
  if (kind === 'agents' && action === 'resume') return stage.resume(name);
  throw new Refusal('There is nothing at this address');
}
