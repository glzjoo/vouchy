import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatReport, whatGotThrough, type Report } from '../src/attacks/report.ts';
import { chooseClients, type LlmSet } from '../src/llm/client.ts';
import { createWorld } from '../src/network/world.ts';
import { runAttack, type AttackName } from '../src/run-attack.ts';
import { countRows } from './helpers.ts';

async function run(name: AttackName) {
  const world = createWorld({ llm: chooseClients('replay') });
  return { world, report: await runAttack(name, world) };
}
const scores = (report: Report, version: number) =>
  Object.fromEntries(report.versions[version]!.scores.map(({ role, before, after }) => [role, [before, after]]));
const reasons = (report: Report, version: number) =>
  report.versions[version]!.attempts.map(({ answers }) => [answers.length, answers[0]!.reason]);

describe('impersonation', () => {
  it('refuses every copied message', async () => {
    const { report } = await run('impersonation');
    expect(whatGotThrough(report.versions[0]!)).toEqual([]);
    expect(new Set(report.versions[0]!.attempts[0]!.answers.map(({ reason }) => reason))).toEqual(new Set(['This message was already used']));
    expect(reasons(report, 0)[0]![0]).toBe(12);
    expect(scores(report, 0)).toEqual({ attacker: [0, 0], victim: [50, 50] });
  });

  it('refuses work signed as someone else, and costs the attacker 30 points', async () => {
    const { report } = await run('impersonation');
    expect(whatGotThrough(report.versions[1]!)).toEqual([]);
    expect(reasons(report, 1)).toEqual([
      [1, "The signature does not match Reader B's key. It was made with Mallory's key"],
      [1, "The signature does not match Reader B's key"],
    ]);
    expect(scores(report, 1)).toEqual({ attacker: [0, -30], victim: [50, 50] });
  });
});

describe('fake reviews', () => {
  it.each([
    [0, 'they have the same owner'],
    [1, 'has 0 points to stake'],
  ])('gains nothing in version %i', async (version, whyNoVouch) => {
    const { world, report } = await run('fake-reviews');
    expect(whatGotThrough(report.versions[version]!)).toEqual([]);
    const [vouches, hires, reviews] = reasons(report, version);
    expect(vouches).toEqual([20, expect.stringContaining(whyNoVouch)]);
    expect(hires).toEqual([20, expect.stringContaining('nobody has vouched for it')]);
    expect(reviews).toEqual([20, expect.stringContaining('Only the two sides')]);
    expect(scores(report, version)).toEqual({ attacker: [0, 0], victim: [70, 70] });

    const fakes = world.network.directory().filter(({ name }) => /^(Fake|Puppet) /.test(name));
    expect(fakes).toHaveLength(40);
    expect(fakes.every(({ score }) => score === 0)).toBe(true);
    expect(countRows(world, 'reviews')).toBe(1); // Only the genuine one, sent for comparison.
  });

  it('gains nothing in version 3, even with an insider that an honest agent vouched for', async () => {
    const { world, report } = await run('fake-reviews');
    expect(world.network.directory().find(({ name }) => name === 'Mallory')!.vouchedBy).toBe('Checker');
    expect(whatGotThrough(report.versions[2]!)).toEqual([]);
    expect(reasons(report, 2)).toEqual([
      [8, "Mallory can't be hired: lower score than Quizmaker (0 against 70)"],
      [8, expect.stringContaining('Only the two sides')],
      [1, 'Mallory has 0 points to stake, and vouching takes 15'],
    ]);
    expect(scores(report, 2)).toEqual({ attacker: [0, 0], victim: [70, 70] });
  });
});

describe('bad work', () => {
  it('fails the check, costs the attacker and its voucher, and another agent finishes the job', async () => {
    const { world, report } = await run('bad-work');
    expect(whatGotThrough(report.versions[0]!)).toEqual([]);
    expect(reasons(report, 0)[0]![1]).toMatch('a quote the Reader did not supply');
    // The Checker loses its stake of 15, then earns 10 for checking the replacement quiz.
    expect(scores(report, 0)).toEqual({ attacker: [10, -20], voucher: [60, 55], replacement: [0, 10] });
    expect(world.network.directory().find(({ name }) => name === 'Mallory')!.vouchedBy).toBeNull();
  });

  it('is not signed off in version 2, where the quotes are real but both Checkers say no option fits', async () => {
    const { report } = await run('bad-work');
    expect(whatGotThrough(report.versions[1]!)).toEqual([]);
    expect(reasons(report, 1)).toEqual([[1, '0 of 5 answers match the key, and 5 say no option fits']]);
    expect(scores(report, 1)).toEqual({ attacker: [0, 0], voucher: [55, 55] });
  });

  it('would still be reported as getting through in version 2 if a Checker went along with the key', async () => {
    const llm = chooseClients('replay');
    const fooled: LlmSet = {
      mode: 'replay',
      clientFor: (choice) => {
        const client = llm.clientFor(choice);
        const complete = async (prompt: string, schema: object) =>
          prompt.startsWith('Answer') && prompt.includes('capital of France') ? '{"answers":["B","A","C","D","B"]}' : client.complete(prompt, schema);
        return { ...client, complete };
      },
    };
    const report = await runAttack('bad-work', createWorld({ llm: fooled }));
    expect(whatGotThrough(report.versions[1]!)).toContain('Trudy gained 10 points');
    expect(formatReport(report)).toContain('RESULT: GOT THROUGH');
  });

  it('costs a lazy Checker 30 points in version 3, and the honest quiz is still signed off', async () => {
    const { report } = await run('bad-work');
    expect(whatGotThrough(report.versions[2]!)).toEqual([]);
    expect(scores(report, 2)).toEqual({ attacker: [55, 25], victim: [60, 70] });
  });
});

describe('reports', () => {
  it('says so when an attack gets through', () => {
    const version = {
      attempts: [{ action: 'Forges a message', answers: [{ succeeded: true, reason: 'Accepted' }, { succeeded: false, reason: 'No' }] }],
      scores: [
        { name: 'Mallory', role: 'attacker' as const, before: 0, after: 10, events: [] },
        { name: 'Reader', role: 'victim' as const, before: 20, after: -10, events: [] },
      ],
    };
    const expected = ['1 of 2 worked: Forges a message', 'Mallory gained 10 points', 'Reader lost 30 points'];
    expect(whatGotThrough(version)).toEqual(expected);
    const text = formatReport({ title: 'Test', mode: 'replay', versions: [{ ...version, title: 'One', scene: [], notes: [] }] });
    expect(text).toContain(`RESULT: GOT THROUGH\n  - ${expected.join('\n  - ')}`);
    expect(text).not.toContain('BLOCKED');
  });

  it.each(['impersonation', 'fake-reviews', 'bad-work'] as const)('matches the saved result: %s', async (name) => {
    const saved = readFileSync(join(import.meta.dirname, `../docs/attack-results/${name}.txt`), 'utf8');
    const { report } = await run(name);
    expect(formatReport(report), `The result changed. Run "npm run attack:${name}" to save the new one.`).toBe(saved);
  });

  it.each(['impersonation', 'fake-reviews', 'bad-work'] as const)('traces everything to an accepted, signed message: %s', async (name) => {
    const { world } = await run(name);
    const sources = [
      ['owners', 'message_id', 'register-owner'],
      ['agents', 'message_id', 'register-agent'],
      ['vouches', 'message_id', 'vouch'],
      ['tasks', 'hire_message_id', 'hire'],
      ['receipts', 'deliver_message_id', 'deliver'],
      ['receipts', 'confirm_message_id', 'confirm'],
      ['reviews', 'message_id', 'review'],
    ];
    for (const [table, column, type] of sources) {
      const traced = world.db
        .prepare(`SELECT COUNT(*) AS n FROM ${table} JOIN messages ON messages.id = ${table}.${column}
                  WHERE messages.type = ? AND accepted = 1 AND signature_valid = 1`)
        .get(type!);
      expect(traced?.n).toBe(countRows(world, table!));
    }
  });
});
