import type { Candidate, Decision, DirectoryEntry, JobSoFar, TaskKind } from './types.ts';

/**
 * Finds the best partner for a task and explains the choice.
 * The hiring agent runs this to choose. The door runs it again to check the choice.
 */
export function discover(directory: DirectoryEntry[], kind: TaskKind, job: JobSoFar): Decision {
  const considered = directory.filter((agent) => agent.skills.includes(kind)).sort(bestFirst);
  const problems = new Map(considered.map((agent) => [agent, problemsWith(agent, kind, job)]));
  const [winner, runnerUp] = considered.filter((agent) => problems.get(agent)?.length === 0);

  const reasonFor = (agent: DirectoryEntry): string => {
    const reasons = problems.get(agent) ?? [];
    if (reasons.length > 0) return reasons.join('; ');
    if (agent !== winner) return whyBehind(agent, winner!);
    return runnerUp ? whyAhead(agent, runnerUp) : 'the only one who can take it';
  };
  const candidates: Candidate[] = considered.map((agent) => ({
    agentId: agent.agentId,
    name: agent.name,
    score: agent.score,
    finishedTasks: agent.finishedTasks,
    eligible: problems.get(agent)?.length === 0,
    reason: reasonFor(agent),
  }));

  const chosenId = winner?.agentId ?? null;
  return { candidates, chosenId, reason: explain(candidates, chosenId) };
}

/** The filter. Returns every reason an agent can't take the task. An empty list means it can. */
function problemsWith(agent: DirectoryEntry, kind: TaskKind, job: JobSoFar): string[] {
  const problems: string[] = [];
  if (!agent.permissions.includes(`do:${kind}`)) problems.push('its owner has not allowed it to do this');
  if (agent.status === 'stopped') problems.push('a person has stopped it');
  if (!agent.founding && !agent.vouchedBy) {
    problems.push(agent.vouchLost ? 'its voucher lost its stake on it' : 'nobody has vouched for it');
  }
  if (agent.score < 0) problems.push(`its score is below zero (${agent.score})`);
  if (job.failedAgentIds.has(agent.agentId)) problems.push('it already failed this task');
  const ownersRole = job.ownersInvolved.get(agent.ownerId);
  if (ownersRole) problems.push(`its owner is already on this job as ${ownersRole}`);
  return problems;
}

/** The ranking: highest score, then most finished tasks, then registered earliest. */
function bestFirst(a: DirectoryEntry, b: DirectoryEntry): number {
  return b.score - a.score || b.finishedTasks - a.finishedTasks || a.registeredOrder - b.registeredOrder;
}

/** Why the winner beat the next best. Goes through the ranking in the same order as bestFirst. */
function whyAhead(winner: DirectoryEntry, runnerUp: DirectoryEntry): string {
  if (winner.score !== runnerUp.score) return 'highest score';
  if (winner.finishedTasks !== runnerUp.finishedTasks) return `same score as ${runnerUp.name}, but more finished tasks`;
  return `tied with ${runnerUp.name}, but registered earlier`;
}

function whyBehind(loser: DirectoryEntry, winner: DirectoryEntry): string {
  if (loser.score !== winner.score) return `lower score than ${winner.name} (${loser.score} against ${winner.score})`;
  if (loser.finishedTasks !== winner.finishedTasks) return `same score as ${winner.name}, but fewer finished tasks`;
  return `tied with ${winner.name}, but registered later`;
}

const MANY = 5;

/** One sentence per part, written from the same values the ranking used. */
function explain(candidates: Candidate[], chosenId: string | null): string {
  const label = (c: Candidate) => `${c.name} (score ${c.score}, ${c.finishedTasks} finished)`;
  const chosen = candidates.find((c) => c.agentId === chosenId);
  const others = candidates.filter((c) => c.eligible && c !== chosen);
  let choice = ''; // Nobody can take the task. The reasons below say why.
  if (chosen && others.length === 0) choice = `Chose ${label(chosen)}, the only one who can take it.`;
  if (chosen && others.length > 0) choice = `Chose ${label(chosen)} over ${others.map(label).join(' and ')}.`;
  return [choice, ...explainSkipped(candidates.filter((c) => !c.eligible))].filter(Boolean).join(' ');
}

/** Names the skipped agents, but counts them when many share a reason, like 40 fake accounts. Each keeps its own reason in `candidates`. */
function explainSkipped(skipped: Candidate[]): string[] {
  const byReason = Map.groupBy(skipped, ({ reason }) => reason);
  return [...byReason].flatMap(([reason, group]) =>
    group.length >= MANY
      ? [`Skipped ${group.length} agents, each for the same reason: ${reason}.`]
      : group.map(({ name }) => `Skipped ${name}: ${reason}.`),
  );
}
