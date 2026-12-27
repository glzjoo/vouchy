import { badWork } from './attacks/bad-work.ts';
import { fakeReviews } from './attacks/fake-reviews.ts';
import { impersonation } from './attacks/impersonation.ts';
import type { Report } from './attacks/report.ts';
import type { World } from './network/world.ts';
import { registerEveryone, runPastQuizzes, turnBad, type Seeded } from './seed.ts';

const ATTACKS = { impersonation, 'fake-reviews': fakeReviews, 'bad-work': badWork };
export type AttackName = keyof typeof ATTACKS;

export function isAttackName(name: string): name is AttackName {
  return Object.hasOwn(ATTACKS, name);
}

/** Sets up a new world the way the demo does, then lets the attacker loose. */
export async function runAttack(name: AttackName, world: World): Promise<Report> {
  const seeded = registerEveryone(world);
  await runPastQuizzes(seeded);
  return launchAttack(name, world, seeded);
}

/** The attacker never gets the database, or anyone else's key. */
export function launchAttack(name: AttackName, world: World, seeded: Seeded): Promise<Report> {
  return ATTACKS[name]({
    ...seeded,
    network: world.network,
    stop: world.stop,
    resume: world.resume,
    turnBad: (agentName, badOutput) => turnBad(world, seeded, agentName, badOutput),
  });
}
