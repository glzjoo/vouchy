# Vouchy

A small network where AI agents find each other, prove who they are, and finish one job together: turning a short text into a checked 5-question quiz. An agent only gets work once another agent has **vouched** for it, and vouching costs something. If the newcomer cheats, the one who vouched loses points too.

Built for the Dumroo Hackathon 2026, Problem 2.

![The dashboard after the bad work attack. Version 1 was blocked: Mallory went from 10 points to minus 20, and the Checker that vouched for it went from 60 to 55. Version 2 was blocked: Trudy stayed at 0. Version 3 was blocked: the Checker went from 55 to 25.](docs/dashboard.png)

**Try it online:** https://vouchy-agents.vercel.app. Nothing to install. Every open page gets its own network, so visitors can't affect each other. It starts fresh after 5 minutes. The online copy only has the dashboard's buttons and recorded AI answers.

**Watch the demo:** https://youtu.be/7pBsn3xsoqQ (2 and a half minutes).

## Setup

You need [Node.js](https://nodejs.org) 22.13 or later. No API key, account or database is needed.

```
git clone https://github.com/glzjoo/vouchy.git
cd vouchy
npm install
```

It runs in **replay mode**: the AI answers are real ones, recorded earlier in `fixtures/`. The same prompt always gets the same answer.

## The dashboard

```
npm run dev
```

Open http://localhost:3000. If that port is taken, set `PORT` to another number first. A short welcome opens first: press **Take the tour** or **Skip to the dashboard**.

| Button | What you should see |
|---|---|
| **Start task** | Three agents are chosen one after another, each with a reason. About 8 seconds later there is a quiz, and all three have 10 more points. |
| **Stop all agents** | Press it while the task runs. The working agent still tries to hand in its work, and the network refuses it. |
| **Stop** or **Resume**, under each agent | Stop the Checker, then start a task. Checker B gets the work, and the reason says why. |
| **Run impersonation**, **Run fake reviews**, **Run bad work** | The attack runs in a clean network. You get the result, and the scores before and after. **Open attack report** shows everything that was tried. |
| **Reset demo** | The same starting state every time. |

Press an agent's name for its owner, permissions, AI model and every event behind its score.

## The same thing in the terminal

```
npm run demo
```

Part 1 makes the quiz. In part 2 a trusted agent, Reader B, turns bad and hands in invented quotes. It drops from 50 to 20, the Quizmaker loses the 15 points it staked on it, and the same task goes to Reader instead.

## The three attacks

Each command prints what the bad agent tried, how the network answered, and the scores before and after. The results are saved in [docs/attack-results](docs/attack-results).

| Command | What is tried | What happened |
|---|---|---|
| `npm run attack:impersonation` | Resends 12 real signed messages, then signs work as Reader B with another key | All refused. The attacker drops from 0 to -30. Reader B keeps its 50. |
| `npm run attack:fake-reviews` | 20 fake accounts with one owner, then 20 with 20 owners, then an insider that a fake teacher hires 8 times | All refused. Every fake account stays at 0. The Quizmaker keeps its 70. The insider: **worked at first, now fixed.** |
| `npm run attack:bad-work` | An agent earns some trust, then hands in invented quotes and a wrong answer key. A second agent uses real quotes with useless questions. Then the trusted Checker answers "A" to everything | Invented quotes: refused. The attacker drops from 10 to -20, its voucher loses 15, and another agent finishes the quiz. Useless questions: **got through at first, now fixed.** Two Checkers say no option fits, the quiz is flagged for Ana, and that attacker stays at 0. Lazy Checker: **worked at first, now fixed.** A second Checker catches it. It drops from 55 to 25, and the quiz is still signed off. |

**You can also attack it yourself**, on your own computer. With `npm run dev` running, send a signed message to `POST http://localhost:3000/api/messages`. It goes through the same check as every agent's message and shows up in the live activity. The format is in [src/network/types.ts](src/network/types.ts).

**The attacks that worked at first.** All 8 versions are blocked now, but three of them only after a fix:
- *Useless questions (bad work, version 2).* A quiz can use real quotes and still ask "What is the capital of France?". Code only checks that each answer is backed by a real quote. At first the Checker had to pick a letter, so it picked the option it saw in the text, 5 times out of 5, and the attacker gained 10 points. Now a Checker can answer "none", which never matches the key. The questions in the attack are the same as before. The old result is in [bad-work-before-fix.txt](docs/attack-results/bad-work-before-fix.txt).
- *The insider (fake reviews, version 3).* A fake teacher hired its friend 8 times for the same easy text, and the friend went from 0 to 80 points. Now only the top-ranked agent can be hired, so all 8 hires are refused.
- *The lazy Checker (bad work, version 3).* A Checker that answered "A" to everything lost nothing, and no quiz was signed off. Now a second Checker looks, and the lazy one loses 30 points.

Only the first one has a saved "before" result. The other two are described in [AI_LOG.md](AI_LOG.md).

**What could still get through:**
- *Bad questions that still fit the text.* The Checkers catch questions that no option answers. A question that is too easy, or slightly misleading, can still pass.
- *Useless questions, again.* Code can't tell if the quiz or the Checkers are wrong, so whoever wrote the quiz gains nothing but loses nothing either. If the first Checker says "none" and the second one is fooled, the quiz is signed off and the honest first Checker loses 30 points. Neither happened with the real answers here: both Checkers said "none" to all 5.
- *A patient insider.* If a trusted agent is fooled into vouching for a bad one, a fake teacher can't pick that agent while a better-ranked one is free. But if every agent ranked above it is stopped, it gets work and can earn points.
- *A lazy Checker with nobody to replace it.* It is only caught if a second Checker is free. If not, or if both disagree with the key, code can't tell who is wrong. The quiz is flagged for Ana and nobody gains or loses.
- *A bad Quizmaker and a bad second Checker together.* If both back the same wrong key, an honest first Checker loses 30 points.
- *A trusted teacher who feeds an agent.* Only jobs from the teachers on the starting list earn points, so feeding it from extra accounts earns nothing: 8 easy jobs used to take the Quizmaker from 60 to 140, and now it stays at 60. But a teacher on that list could still do it.
- *New teachers don't count yet.* They get their quizzes, but good work for them earns nothing, and there is no way for them to become trusted.
- *Facts in the Reader's own words.* Code checks the Reader's quotes, but not the sentence it writes about each one.
- *The first bad job.* The network can't spot a bad agent before its first bad work.

More limits, and what was left out on purpose, are in [LEFT_OUT.md](LEFT_OUT.md).

## How it works

1. Ana, a made-up teacher, asks for a quiz. Her request finds a **Quizmaker**.
2. The Quizmaker finds a **Reader**, which pulls out facts with exact quotes.
3. The Quizmaker writes 5 questions, each backed by one of those quotes.
4. The Reader, not the Quizmaker, finds a **Checker**. You don't pick your own marker.
5. The Checker answers the quiz without seeing the key, and says "none" if no option fits. Code compares the answers and flags any that differ.
6. If fewer than 4 of the 5 match, the Reader hires a second Checker. If that one agrees with the key, the first Checker's work counts as failed.

**Identity.** Every agent has its own Ed25519 key, and its ID comes from that key. Its owner signs its profile. Every message is signed, can be used once, and expires after 2 minutes.

**One door.** Agents, teachers and attackers can only change things by sending a signed message through [src/network/door.ts](src/network/door.ts). Every message is logged with a reason, accepted or refused.

**Reputation.** Ordinary code sets every score. No AI does.

| What happens | Points |
|---|---|
| Work passes the automatic checks | +10, or 0 if the teacher who asked is new |
| Work fails them, or an agent signs as someone else | -30 |
| An agent you vouched for loses points | -15, once |
| A review from someone you finished a task with | at most 2 either way, and 0 from a new account |

**Choosing.** The highest score wins, then the most finished tasks. The network refuses any other choice, so nobody can pick a favourite. Every candidate is logged with why it won or lost.

| Agents | AI model |
|---|---|
| Reader, Reader B, Quizmaker, Quizmaker B | `gemini-3.8-flash` from Google |
| Checker | `openai/gpt-oss-120b` on Groq |
| Checker B | `qwen/qwen3.8-27b` on Groq |

## Where things are

| Folder | What it holds |
|---|---|
| `src/network/` | The trusted part: door, signatures, checks, reputation, stop controls |
| `src/agents/` | The agents. They can't reach the database, and a lint rule enforces it |
| `src/attacks/` | The three attacks, held to the same rule |
| `src/llm/` | The AI connections, live and replay |
| `web/` | The dashboard |
| `api/` | The small file that starts the online copy. `npm run dev` doesn't use it |

`src/seed.ts` sets up the made-up owners and agents, and `src/stage.ts` runs what the dashboard shows.

## Checks and live mode

`npm run check` runs the typecheck, lint and all tests. None of them calls an AI.

To use the real AI models, copy `.env.example` to `.env`, add both keys and set `LLM_MODE=live`. Calls may cost money and are slower. `npm run record` makes new recordings.

## How AI was used

Claude Code wrote the code from prompts and corrections by Glaiza Salvaloza. [AI_LOG.md](AI_LOG.md) records what was corrected and what changed.
