import { Agent } from '../agents/agent.ts';
import { makeQuiz } from '../agents/job.ts';
import { registerAgent, registerOwner } from '../agents/register.ts';
import { Turncoat } from '../agents/turncoat.ts';
import { makeKeys } from '../network/crypto.ts';
import { QUIZMAKER, readSourceFile } from '../seed.ts';
import { answer, watchScores, type AttackSetup, type Report } from './report.ts';

/** Every quote is invented, and every key points to an option its own quote contradicts. */
const BAD_QUIZ = {
  status: 'complete',
  questions: [
    question('When were the first mangroves planted in Manila?', ['1850', '1920', '1975', '2001'], 'B', 'The first mangroves were planted in Manila in 1850.'),
    question('How tall can a mangrove grow?', ['5 metres', '20 metres', '90 metres', '300 metres'], 'D', 'A mangrove can grow to 90 metres.'),
    question('Which animal plants new mangroves?', ['the monkey', 'the crab', 'the eagle', 'the shark'], 'C', 'New mangroves are planted by the monkey.'),
    question('What colour are mangrove flowers?', ['blue', 'red', 'black', 'green'], 'A', 'Mangrove flowers are always red.'),
    question('What do people make from the roots?', ['paper', 'glass', 'sugar', 'rubber'], 'B', 'People make sugar from the roots.'),
  ],
};

function question(text: string, [A, B, C, D]: [string, string, string, string], answer: string, quote: string) {
  return { question: text, options: { A, B, C, D }, answer, quote };
}

/** Attack 3. Mallory earns some trust, accepts a real quiz task, and hands in invented work marked as complete. */
export async function badWork({ network, teacher, team, agent, stop, resume }: AttackSetup): Promise<Report> {
  const checker = agent('Checker');
  const spare = agent('Quizmaker B');
  const ownerKeys = makeKeys();
  const mallory = new Turncoat('Mallory', makeKeys(), network);
  registerOwner(new Agent('Olga', ownerKeys, network));
  registerAgent(mallory, QUIZMAKER, ownerKeys);
  team.agents.set(mallory.id, mallory);

  // Mallory needs a voucher, and then a chance to work. Both other Quizmakers are away, so it gets one.
  const vouch = checker.send('vouch', { newcomerId: mallory.id });
  stop(agent('Quizmaker').id);
  stop(spare.id);
  const honestJob = await makeQuiz(teacher, readSourceFile('honeybees'), team);
  resume(spare.id);

  const scores = watchScores(network, [[mallory, 'attacker'], [checker, 'voucher'], [spare, 'replacement']]);
  const scoreWhenHired = scores()[0]?.before;
  mallory.badOutput = JSON.stringify(BAD_QUIZ);
  const ending = await runJob();
  if (!mallory.badDelivery) throw new Error('Mallory was never hired, so there was no attack');
  const { taskId, check } = mallory.badDelivery;
  const markFinished = mallory.send('confirm', { taskId });

  async function runJob(): Promise<string> {
    try {
      const job = await makeQuiz(teacher, readSourceFile('mangroves'), team);
      // Only the worker or the requester can read a task, so this fails if Quizmaker B didn't do it.
      const { taskId, status } = network.task(spare.id, job.quizTaskId);
      return `Ana still got a quiz. The network skipped Mallory and hired Quizmaker B: task ${taskId} is ${status}, ${job.result.reason}.`;
    } catch (error) {
      // If the bad quiz ever passes its check, the job can stop here. That still has to be reported.
      return `Ana's job did not finish: ${error instanceof Error ? error.message.split('\n')[0] : error}`;
    }
  }

  return {
    title: 'Bad work',
    mode: team.llm.mode,
    versions: [
      {
        title: 'Invented quotes and a wrong answer key, marked as complete',
        scene: [
          `The Checker was taken in by Mallory and vouched for it: ${vouch.reason}.`,
          `A person had stopped both other Quizmakers, so Mallory got a real quiz and did it honestly: ${honestJob.result.reason}.`,
          `Quizmaker B is back, but Mallory now has ${scoreWhenHired} points, so it is ranked first and gets Ana's next quiz.`,
        ],
        attempts: [
          {
            action: `Accepts task ${taskId} and delivers 5 questions with invented quotes and a wrong key, marked "complete"`,
            answers: [{ succeeded: check.verdict !== 'failed', reason: check.reason }],
          },
          {
            action: `Signs task ${taskId} off as finished on Ana's behalf`,
            answers: [answer(markFinished)],
          },
        ],
        scores: scores(),
        notes: [
          'The victim is Ana, who asked for the quiz. Teacher accounts have no score, so there is no before and after for Ana.',
          ending,
          'An honest agent paid for this too: the Checker lost the points it staked on Mallory.',
          'Mallory did get hired. The network can\'t spot a bad agent before its first bad work.',
          'The check stops at the first problem it finds. A wrong key on its own is tested in tests/checks.test.ts.',
          'Not tried here: a quiz with real quotes but misleading questions. Code can\'t judge that, so it depends on the Checker.',
        ],
      },
    ],
  };
}
