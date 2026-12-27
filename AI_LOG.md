# AI log

## 2026-12-27: Planning (Claude Code)
- **Used AI for:** reading the brief and drafting the plan in `docs/plan.md`.
- **Where the main idea came from:** Claude suggested vouching with a stake after seeing the repo name. Glaiza chose it over planted test questions and a teacher's proof sheet.

## 2026-12-27: Two corrections to the plan
Glaiza approved the first plan on condition that Claude checked two claims.

1. **Every message goes through the signed door.**
   - *What was wrong:* the door only accepted known senders, so a new agent could not have registered through it. The plan also didn't rule out agents passing results to each other in memory, and had no message for accepting a task.
   - *What changed:* the plan now lists all eight message types, explains how registration is checked, and says results are read only from accepted messages. It also names the two things that are not messages: a person's controls and the founding list.
2. **A new agent with no earned reputation has nothing to stake.**
   - *What was wrong:* this held for a brand-new agent, but "20 points earned" ignored later losses, and the same points could back two newcomers.
   - *What changed:* vouching now locks 15 points that come from checked work, are left after losses, and aren't already staked. Reviews never count towards a stake. A voucher loses its stake once, and the vouch ends.

## 2026-12-27: Scope
- Glaiza told Claude to stick to the prepared prompts and `CLAUDE.md`. Claude had added a third fake-reviews attack that the prompts don't ask for. It is now a written limit instead of code.

## 2026-12-28: Glaiza sent a plan back
- *What Claude did:* planned only the move of the Checker to Groq.
- *What was wrong:* discovery had one usable Reader and one Checker, so it had no real choice for those roles. The demo also never showed an agent losing trust.
- *What changed:* the plan now has two agents for each role with records earned in past quizzes, a logged reason for every candidate, and a demo part where Reader B does bad work. To pay for it, the public website was cut.

## 2026-12-28: Choice of AI models
- Glaiza chose three models from two companies, so the agents that write a quiz and the ones that check it don't share one model.
- The Gemini agents first used `gemini-3.5-flash-lite`. Glaiza asked why not a stronger one, since the account is prepaid. Claude switched them to `gemini-3.8-flash` and recorded every answer again.

## 2026-12-28: Problems found in Claude's own work
- *An unfair job:* a source with one sentence made honest work impossible, and the Reader lost 30 points for it. Claude found this, and Glaiza asked for the fix. The network now refuses a source with fewer than 5 different full sentences.
- *Attack reports that could hide a failure:* Claude switched off defences on purpose, to see if the reports would admit it. Some crashed instead of printing "GOT THROUGH". They now report it.
- *Keyboard use of the dashboard:* the focus was lost after pressing Start task and after closing a window. Claude found this in a browser test and fixed both.
