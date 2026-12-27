# Vouchy: a small network where AI agents earn trust

## Context
Solo entry for Dumroo Hackathon 2026, Problem 2. The goal is the smallest build that covers every judging row and can be explained file by file on the final call. Deadlines (PHT, 28 Dec): freeze 5:30 PM, submit by 8:00 PM, hard stop 9:30 PM.

**Decided:** real recordings from three models (table below); vouching with a stake as the original feature; one process with one signed door.

**Order of authority:** the brief, then `CLAUDE.md`, then the current build prompt, then this plan.

**Needed to record, or to run live:** `GEMINI_API_KEY` and `GROQ_API_KEY` in `.env`. Replay needs neither.

| Agent | Provider | Model |
|---|---|---|
| Reader, Reader B, Quizmaker, Quizmaker B | Gemini | `gemini-3.8-flash` |
| Checker | Groq | `openai/gpt-oss-120b` |
| Checker B | Groq | `qwen/qwen3.8-27b` |

The model is part of the profile the owner signs, and each agent works with the model its profile names.

## How one quiz gets made
A made-up teacher account, Ana, presses Start task. Every "finds" below is the same discovery function.

1. Ana's signed request finds a **Quizmaker**.
2. The Quizmaker finds a **Reader**, who returns facts with exact quotes. Code checks them.
3. The Quizmaker returns 5 questions, each with 4 options, the key and a quote. Code checks them.
4. The **Reader**, not the Quizmaker, finds a **Checker**: *you don't pick your own marker*.
5. The Checker gets the source and the questions. The server builds that input itself from the accepted delivery and leaves out the key and quotes, so no agent passes them along.
   Each Checker runs on a different company's model from the Quizmaker, so it is less likely to share its mistakes. It answers all 5 questions in one call.
6. Code compares the answers with the key. Mismatched questions are flagged for Ana.

**Checks, all plain code**

| Work | Passes when |
|---|---|
| Source, before anyone is hired | at least 5 different sentences of 15 characters or more, so nobody can be given an impossible job |
| Facts | at least 5 different quotes, each 15 characters or more and an exact substring of the source |
| Quiz | exactly 5 questions with 4 different options; each quote is one of the Reader's; the correct option appears in the quote and no wrong option does (whole words, ignoring case) |
| Answers | all 5 answered, with a letter or "none" if no option fits. "none" never matches. 4 or 5 match the key: Quizmaker and Checker both pass. Fewer: a second Checker with another owner is hired. If its answers match, it and the Quizmaker pass and the first Checker fails. If they don't, or nobody is free, the quiz is flagged for Ana and nobody gains or loses, because code can't tell who is wrong |

A quiz that fails its check loses points on delivery. One that passes earns nothing until the Checker's answers match.

Honest agents run the same check on their own work before delivering and may retry twice, so one odd model answer doesn't cost them points. The retry prompt says which attempt it is and why the last answer was refused, so each attempt has its own recording. After the third attempt the work is delivered as it is.

## The signed door
`receive(envelope)` is the only way an agent, a teacher account or an attacker can change anything. `POST /api/messages` calls the same function, so a judge can attack it from outside.

**Envelope:** `{ body: string, signature }`. `body` is JSON text holding `from`, `type`, `nonce`, `sentAt` and `payload`. The signature is verified over that exact string before anything in it is trusted.

**Checks, in order:** find the sender's key, signature, sent within 2 minutes, unused nonce, not stopped, permission, then the action's own rules. Every result is logged with its reason, accepted or refused.

| Message | Signed by | What it does |
|---|---|---|
| `register-owner` | the new owner | Adds an owner |
| `register-agent` | the new agent, with its owner's signature on the profile | Adds an agent |
| `vouch` | the voucher | Stakes points on a newcomer |
| `hire` | an owner, or an agent that is vouched for | Names the chosen worker for a task |
| `accept` | the worker | Takes the task |
| `deliver` | the worker | Hands in the work and says which AI made it, which triggers the automatic check |
| `confirm` | the requester | Second signature on finished work. The two together are the receipt |
| `review` | either side | Thumbs up or down |

- **Registration** is the one case where the sender isn't known yet. The door takes the public key from the message itself, requires the sender's ID to equal the hash of that key, and then runs the same checks as for any other message.
- **A nonce counts as used only if its signature was valid,** so a forger can't use up someone else's.
- **The profile an owner signs includes the agent's ID,** so the signature can't be copied onto another agent.
- **Who may hire whom.** A `hire` for `read` or `check` names only the parent quiz. Only the Quizmaker on that quiz can hire its Reader, and only that Reader can hire its Checker.
- **No shortcuts in memory.** `hire()` never returns what a worker handed over directly. It returns the output stored by an accepted `deliver`. A worker likewise reads its input from the accepted `hire`.
- **The teacher's request** is a `hire` signed with Ana's demo key, which the server holds.
- **The starting state** is built with the same messages: registrations, six past quizzes, three vouches.
- **All three attacks** send every message through `receive()`. A lint rule stops `src/agents/` and `src/attacks/` from importing the database, `actions.ts` or the code that writes reputation.

**Two things are not messages, on purpose**
- *A person's controls* (stop, resume, reset). They come from the dashboard, not from an agent. Stops and resumes are logged in `controls`; a reset throws the whole network away, log included. No message can trigger them.
- *The founding list.* `seed.ts` marks the three main agents as founding members, and Ana, Ben and Dan as trusted teachers. No message can set either mark.

## Data model (SQLite, 10 tables)
| Table | Holds |
|---|---|
| `owners` | id (hash of public key), name, public key, trusted teacher or not |
| `agents` | id (hash of public key), owner, unique name, exact profile text (skills, permissions, provider and model), owner's signature on that text, founding or not, status `active` or `stopped` |
| `vouches` | voucher, newcomer, points staked, status `open` or `lost`, the signed message that made it |
| `messages` | exact signed text, signature, claimed sender, whose key really signed it, type, nonce, accepted or refused, reason |
| `tasks` | kind (`read`, `quiz`, `check`), parent task, requester, worker, input, output, status, check result |
| `decisions` | who was choosing, every candidate with the reason for or against, who was chosen, one-sentence reason |
| `receipts` | task, hash of the output, the `deliver` and `confirm` messages |
| `reviews` | task, reviewer, subject, thumbs up or down, weight used (1 point for every 20 the reviewer has earned, at most 2); unique per task and reviewer |
| `reputation_events` | agent, points, kind (`check`, `review`, `vouch`, `impersonation`), reason, task |
| `controls` | what a person did: stop, resume; which agent or all; when; after which message |

- **Score:** never stored. It is always the sum of an agent's events.
- **Permissions:** for example, Quizmaker has `do:quiz` and `hire:read`; Reader has `do:read` and `hire:check`; Checker has only `do:check`.

## Discovery
The choosing agent reads the directory (reading changes nothing), picks a partner and names it in a signed `hire`.

1. **Filter.** A candidate must have the skill and permission, be active, be a founding member or vouched for, have a score of 0 or more, and have a different owner from everyone already on the job.
2. **Rank.** Highest score, then most finished tasks, then earliest registered.
3. **Explain.** Code writes the reason from the same values it sorted by. Every candidate is saved with its score and why it won or lost, for example: *"Reader: lower score than Reader B (20 against 40)"*. If several things rule an agent out, all of them are listed.

The door doesn't take the agent's word for it. It runs the same discovery again, refuses any worker except the top-ranked one, and writes the `decisions` row itself. So nobody can pick a favourite, not even the one asking.

If the chosen agent fails, it is excluded and discovery runs again. Each role has two agents, so there is a real choice to explain.

**Starting state:** every score comes from past quizzes run through the real code from recordings, not from typed-in numbers.

1. Ana asks for 2 quizzes. The three main agents reach 20 each.
2. Each main agent stakes 15 points on a spare: Reader on Quizmaker B, Quizmaker on Reader B, Checker on Checker B.
3. Ben asks for 3 quizzes. Ben owns the Reader, so it is skipped and Reader B gets the work. Dan, who owns the Checker, asks for 1, so Checker B gets that one.

| Agent | Starting score | Finished tasks |
|---|---|---|
| Quizmaker / Quizmaker B | 60 / 0 | 6 / 0 |
| Reader / Reader B | 20 / 40 | 2 / 4 |
| Checker / Checker B | 50 / 10 | 5 / 1 |

The two Checkers use different models. The two Readers use the same model and prompts, and so do the two Quizmakers, so replay gives them the same answers to the same text. Their records show how much proven work each has done, not a difference in talent.

## The demo
1. **Ana asks for a quiz about mangroves.** Reader B beats Reader and Checker beats Checker B, on score. All of it is honest work.
2. **Ana asks for the same quiz again, and Reader B turns bad.** It hands in invented quotes, which are scripted. It drops 30 points, its vouch ends, and the Quizmaker loses the 15 points it had staked. The Quizmaker needs the identical task done, looks again and picks Reader. The quiz still gets finished.

Attack 3 is a newcomer that cheats. This is a trusted agent that goes bad.

## Reputation rule
> Everyone starts at zero. Apart from the three founding members, an agent gets no work and no points until an agent with a different owner vouches for it. Vouching means staking 15 points. They must come from checked work, be left over after the voucher's own losses, and not already be staked on someone else, so an agent that has earned nothing can't vouch for anyone. Work that passes the automatic checks earns 10 points, if the teacher who asked is on the trusted list; work that fails, or signing as someone else, loses 30. The first time a newcomer loses points this way, its voucher loses the 15 and the vouch ends, so the newcomer gets no more work until someone else takes the risk. A review moves a score by at most 2 points, scaled by the points the reviewer has earned from checked work, and counts only for a finished task that both sides signed, between different owners, once per side.

**What an agent can stake** = its check, impersonation and vouch events added up, minus 15 for each open vouch. Reviews are left out, so praise can never become a stake.

| Agent | Can stake | Can it vouch? |
|---|---|---|
| New, nothing earned | 0 | No |
| Has only good reviews | 0 | No |
| Founding member before any task | 0 | No, there is no exception |
| Two passed checks | 20 | Yes, once. That leaves 5 |
| Two passed checks, then one failure | -10 | No |

| How someone would cheat | What happens |
|---|---|
| Many accounts, one owner | Same-owner reviews and vouches are refused |
| Many accounts, many owners | None has points to stake, so they can't vouch each other in: no tasks, no receipts, no reviews |
| Drop a bad score and rejoin | The new account is at zero and needs a new voucher |
| Behave, then cheat | One failure costs three successes, and the voucher pays too |
| Send work as someone else | The signature fails. If it matches another registered key, that agent loses 30 |
| Cheat repeatedly to ruin the voucher | The voucher loses 15 once, because the vouch ends |
| Get one member vouched for, then have a fake teacher hire it for easy real work | The door refuses the hire while a better-ranked agent is free. Tested as fake reviews version 3 |
| Open more teacher accounts and feed easy jobs to the top agent | Good work for a new teacher earns nothing. Tested with 8 jobs from 1 account, and from 8 accounts |
| **Fool the founding members** | **Not prevented: someone has to be trusted first** |

## The three attacks
Each lives in one file used by both the command and the dashboard button, and acts only through the signed door. It prints what was tried, how the network responded, and scores before and after, then saves to `docs/attack-results/`.

1. **Impersonation.** (a) Mallory resends real signed messages. (b) Mallory signs work as the hired Reader with Mallory's own key. For (a) nobody loses points, because a copy doesn't prove who sent it.
2. **Fake reviews.** (a) 20 accounts, one owner. (b) 20 accounts, 20 owners; they also try to vouch for each other with nothing to stake. (c) An insider: the Checker has vouched for Mallory, and a fake teacher hires it 8 times for the same easy text.
3. **Bad work.** (a) A person has stopped both other Quizmakers. Mallory, vouched for by Checker, does one honest quiz. Quizmaker B is resumed, but Mallory now ranks higher, gets the next job, and returns invented quotes and a wrong key marked complete. Expected: refused, Mallory -30, Checker -15, and Quizmaker B finishes the job. (b) Trudy hands in real quotes with useless questions, which code can't fault but two Checkers can. (c) The Checker answers "A" to everything, and a second Checker shows it was careless.

These are predictions. The proposal uses only the saved real output.

## Human control
- Stop one agent or all of them. The door refuses anything from a stopped agent, so work already in progress can't be delivered, and its open task is marked `stopped`.
- The dashboard polls `/api/state` twice a second. That is easier to explain than a live stream.
- A stopped task stays stopped, even if the agent is resumed. Whoever hired it can hire again.
- Each attack starts from a clean network, like its command, so its result is always the same.
- Replay waits 2.5 s per model call on the dashboard so Stop can be pressed halfway, and 0 s in the terminal and tests.

## Files
**`src/network/`: the trusted part**

| File | Job |
|---|---|
| `types.ts` | Shared types and the shape of each message |
| `crypto.ts` | Make keys, derive an ID, sign and verify exact text |
| `db.ts` | Create the ten tables |
| `door.ts` | `receive()`: the ordered checks, and the log |
| `records.ts` | Reads members, tasks and the job so far. Changes nothing |
| `actions.ts` | What each of the eight accepted messages does |
| `discovery.ts` | Filter, rank and explain |
| `checks.ts` | The three automatic checks |
| `reputation.ts` | The rule above; every point value sits at the top |
| `control.ts` | Stop and resume |
| `activity.ts` | Reads the log for the dashboard. Changes nothing |
| `world.ts` | `createWorld()`: one database, its keys, its agents and its model clients |

**`src/agents/`: the untrusted part**

| File | Job |
|---|---|
| `agent.ts` | Holds one key; `send()` and `hire()` |
| `register.ts` | Registers an owner, or an agent with its owner's signature |
| `turncoat.ts` | An agent that turns bad when told to. Used by the demo and attack 3 |
| `reader.ts`, `quizmaker.ts`, `checker.ts` | One prompt and one `work()` each |
| `job.ts` | The six steps above, top to bottom |

**`src/llm/`**

| File | Job |
|---|---|
| `config.ts` | Which provider and model each agent uses |
| `client.ts` | The `LlmClient` interface, and choosing the mode |
| `live.ts` | Live calls to any provider, with a queue. After a rate limit it waits and tries the same model once more. No fallback to another model |
| `gemini.ts`, `groq.ts` | Only what differs: address, key, request and reply format |
| `replay.ts` | Finds a recording by provider, model and prompt; stops with a clear error if there is none |

**`src/attacks/`**: `impersonation.ts`, `fake-reviews.ts`, `bad-work.ts`, and `report.ts` (the shared before-and-after format)

**`src/` entry points**

| File | Job |
|---|---|
| `run-attack.ts` | Sets up a fresh network and runs one attack in it. Used by the command; the dashboard uses its second half |
| `seed.ts` | Made-up owners, agents, the founding list, six past quizzes, three vouches, and the demo's bad Reader |
| `stage.ts` | The one network the dashboard shows, and the job or attack running in it |
| `app.ts` | HTTP routes |
| `server.ts` | Starts the routes and the dashboard on one port |
| `env.ts` | Reads `.env` if there is one |
| `cli.ts` | `demo`, `attack <name>` and `record` |

**`web/`**: `main.tsx`, `App.tsx` (layout and polling), `api.ts`, `Agents.tsx`, `Activity.tsx`, `Controls.tsx` (start, stop all, reset, mode label), `Results.tsx` (attack buttons, scores before and after, the quiz and its flagged questions), `Dialog.tsx`, `styles.css`

**`tests/`**: `door`, `discovery`, `checks`, `reputation`, `job`, `llm`, `control`, `attacks`, `demo`, `dashboard`

**`scripts/`**: `check.js` (typecheck, lint and tests side by side), `stop-hook.js` (runs the check when Claude Code stops)

**Other**: `sources/` (3 original short texts), `fixtures/` (real recordings with provider, model and date), `README.md`, `LEFT_OUT.md`, `AI_LOG.md`, `docs/attack-results/`

## Technical choices, checked 27 Dec
- **SQLite:** Node's built-in `node:sqlite`, so nothing to compile. It ran on Node 24.22 with no flag or warning. Require Node 22.13 or later.
- **TypeScript 6.0.3, pinned.** The latest is 7.1.2, but `typescript-eslint` only supports versions below 6.1.
- **Line endings:** a `.gitattributes` file forces LF. Otherwise Git on Windows can change the source texts, and replay would no longer find its recordings.
- **Other packages:** `tsx`, Express, Zod, Vitest, ESLint, React, Vite, Tailwind, and two open fonts installed as packages, so the dashboard works offline.
- **Dashboard:** Vite runs inside the server, so `npm run dev` starts one program and there is no build step. It can only be reached from the same computer.
- **Groq:** plain `fetch` to its chat completions endpoint, always with a strict JSON schema. Real calls on 28 Dec confirmed that both models accept it. Qwen also needs `reasoning_format: hidden`, and is a preview model, so Groq could withdraw it; replay would still work.
- **Rate limits:** wait as long as the provider asks, or 30 seconds, and try the same model once more. If it asks for more than 60 seconds, or fails again, show the error. Groq lets Qwen write 1,000 tokens a minute, so answers are capped at 900. An answer that was cut off counts as an error.
- **Gemini:** plain `fetch`, with `gemini-3.8-flash` on a prepaid plan. It is only called when recording. Uses the `interactions` endpoint that Google's docs now show for JSON output, with `store: false`. A real call on 28 Dec confirmed the format. Only made-up text is sent.

## Build order
1. Project setup, `.gitattributes`, and one real Gemini call.
2. `crypto`, `db`, `door`, `checks`, `discovery`, basic `reputation`, the agents, recordings, `npm run demo`. The door and signing come first, because everything else goes through them.
3. Vouching, reviews, impersonation penalty, the three attacks, saved results.
4. Dashboard.
5. README, clean-clone test, secrets check (from 5:30 PM).

### Approved improvements, in build order (28 Dec review)
1. **Close the farming hole. Built.** The door only accepts the top-ranked worker, and fake reviews has a version 3 that tries to get around it.
2. **Refuse look-alike names. Built.** Names use plain letters, numbers and single spaces, and capitals don't make a name different. The rule is in `actions.ts` and covers owners and agents.
3. **Poor work, reported honestly. Built.** A second bad work version: real quotes with useless questions. It got through: the real Checker matched the key 5 times out of 5, so the attacker gained 10 points. The attack was not changed after seeing the result. Item 5 fixes it.
4. **A second Checker when the first disagrees with the key. Built.** A Checker that answered "A" to everything lost nothing and blocked every quiz. The rule is in `actions.ts` (`buildInput` and `failDoubtfulChecker`), and it is version 3 of bad work.
5. **A Checker can answer "none". Built.** For a question that isn't about the text, or that no option answers. "none" never matches the key, so useless questions are flagged for Ana instead of signed off. The rule was worded once and recorded once. Both Checkers said "none" to all 5 useless questions, and still match the key 5 of 5 on all three honest quizzes.
6. **New teachers can't create points. Built.** Free accounts could feed easy jobs to the top agent, 60 to 140 in 8 jobs. The rule is in `actions.ts` (`isForTrustedTeacher`).

No new features after 2:15 PM, so the video and proposal are done before the freeze.

**If time runs short, cut:** dashboard polish. The public site was cut at first and built later. Never cut an attack, Stop, or the clean-clone test.

## Left out, and why (starts `LEFT_OUT.md`)
| Left out | Why |
|---|---|
| Login for the supervisor | Each visitor gets their own separate copy, on their own machine or online, and is its supervisor |
| Agents on separate machines | The signed door already separates them; more to start and break |
| Blockchain or shared ledger | One server is enough to show the trust rules |
| Payments, chat, feeds | Not needed to finish or trust a task |
| A fair share of work for newcomers | The highest score wins, so newcomers wait. A real limit |
| Giving a stake back once the newcomer is proven | Staked points stay locked for now. Needs a rule for when trust is "enough" |
| A way for new teachers to become trusted | The trusted teachers are a fixed starting list. Needs a rule for when a teacher has earned trust |
| Planted test questions for the Checker | A second Checker now catches a careless one, but only if one is free |
| Every kind of look-alike name | Other capitals, extra spaces, foreign letters and hidden characters are refused. "Qu1zmaker" is still allowed, but trust belongs to the ID |
| Key recovery and rotation | Doesn't affect the three attacks |

## Coverage
| Judging row | Points | Covered by |
|---|---|---|
| Teamwork and discovery | 25 | `job.ts`, `discovery.ts`; three finds per quiz, each with a logged reason; `npm run demo` |
| Trust and safety | 25 | `door.ts`, `reputation.ts`, `checks.ts`, three attack commands, saved results including what got through |
| Code quality | 20 | Trusted and untrusted code in separate folders, one job per file, `npm run check`, a test per attack |
| Original thinking | 15 | Vouching with a stake; "you don't pick your own marker"; quizzes designed so code can check the key |
| Demo and explanation | 15 | Dashboard, video, README, `AI_LOG.md`, one-page proposal |

| Brief's "what to build" | Covered by |
|---|---|
| Profiles | Owner-signed profile; `Agents.tsx` |
| Discovery, teamwork | As above |
| Trust | Reputation rule and the cheating table |
| Human control | `control.ts`, `Activity.tsx`, `Controls.tsx` |
| Bonus feature | Vouching |

| Submission item | Covered by |
|---|---|
| Public GitHub repo | This repo, made public by hand after the secrets check |
| Demo video | Recorded from the dashboard at 1280x660 |
| Proposal | Written from `docs/attack-results/`, `LEFT_OUT.md` and `AI_LOG.md` |
| Resume | Prepared separately in `submission/`, never committed |
| Notes (optional) | Commands, replay mode, main known limit |
| Live URL (optional) | Cut at first, then built as an online copy of the dashboard with recorded answers only. See `src/online.ts` |

**Where the vouching idea came from:** Claude suggested it after seeing the repo name, and Glaiza chose it over two other options.

## Verification
- `npm run check` passes: typecheck, lint and tests.
- Clone into an empty folder, `npm install`, `npm run demo` with no `.env`: 5 questions, 5 decisions with every candidate and a reason, mode shown as replay. Run it twice: same scores and same quiz.
- Run each attack command and compare its output with the saved results.
- Door tests: a changed byte fails the signature; a reused nonce is refused; registering with an ID that doesn't match the key is refused; a Checker that tries to hire is refused; the Checker's input has no key or quotes; stopping mid-task blocks delivery.
- Door coverage test: after the demo and after each attack, every owner, agent, vouch, task, receipt and review traces back to an accepted signed message.
- Stake tests: every row of the "Can it vouch?" table, plus a second vouch refused when the points are already staked.
- Every score equals the sum of its events.
- Dashboard in a 1280x660 browser: every button works by keyboard, no scrolling, Stop all agents pressed halfway, then Reset demo.
- Provider tests: the Checker sends all 5 questions to Groq in one call; when Groq fails, the job stops with Groq's error and no other model is asked; a recording from another provider or model is refused.
- Demo tests: starting scores trace to finished tasks; bad work costs Reader B and its voucher and the same task goes to Reader; every agent can be replaced in replay.
- No test makes a live call. Live mode is only for `npm run record`.
