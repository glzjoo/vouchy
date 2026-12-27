import { signText, type Keys } from '../network/crypto.ts';
import type { Profile, Result } from '../network/types.ts';
import type { Agent } from './agent.ts';

/** What an owner decides about an agent: what it can do, what it is allowed to do, and which AI it uses. */
export type ProfileDetails = Pick<Profile, 'description' | 'skills' | 'permissions' | 'runsOn'>;

/** An owner is a member too, with a key of its own. */
export function registerOwner(owner: Agent): Result {
  return owner.send('register-owner', { name: owner.name, publicKey: owner.publicKey });
}

/** The owner signs the agent's profile, ID included. The agent then registers itself with that signature. */
export function registerAgent(agent: Agent, details: ProfileDetails, ownerKeys: Keys): Result {
  const profile: Profile = { agentId: agent.id, ownerId: ownerKeys.id, name: agent.name, ...details };
  const profileText = JSON.stringify(profile);
  return agent.send('register-agent', {
    publicKey: agent.publicKey,
    profile: profileText,
    ownerSignature: signText(profileText, ownerKeys.privateKey),
  });
}
