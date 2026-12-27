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
- *A cheat that was easier than the README said:* Glaiza asked Claude to review the project as a strict judge. The README said an insider ring would be "slow". When Claude tried it, a fake teacher hired a vouched-for agent 8 times for the same text. The agent went from 0 to 80 points and was chosen for the next quiz. Glaiza had rejected this attack version on 27 December, and approved it after seeing the result. The network now refuses anyone but the top-ranked agent, and the attack is version 3 of fake reviews.
- *Keyboard use of the dashboard:* the focus was lost after pressing Start task and after closing a window. Claude found this in a browser test and fixed both.
- *A message that covered the page:* after the fake reviews attack, Glaiza stopped both Quizmakers and started a task. The dashboard named all 40 fake accounts one by one, over the header and the agents. It now counts agents that were skipped for the same reason, and a long message scrolls inside its bubble.
- *Bad work that nothing catches:* in the same review, Claude found that a quiz with real quotes and useless questions passes the code check. Glaiza approved adding it as an attack, with a real answer from the Checker. It got through, 5 out of 5. The attack was left as it was, and the result is reported as a failure.
- *A lazy Checker that lost nothing:* Glaiza asked for a second strict review. Claude tried a Checker that answers "A" to everything. It kept its points, no quiz was signed off, and none of the documents said so. Glaiza approved a fix: the network now lets a second Checker look, and the first one loses 30 points if the second agrees with the key. The useless-questions attack still gets through.
- *Useless questions, fixed:* Glaiza asked if the weaknesses in the proposal could be improved, and approved Claude's plan to fix this one. The Checker had to pick a letter even when no option made sense. It can now answer "none". The rule was worded once and recorded once: both Checkers said "none" to all 5 useless questions, and the honest quizzes still match 5 of 5. The questions in the attack didn't change. Its report used to count passing the code check as a success. It now counts whether the quiz is signed off, and still says that code alone lets it in.
- *A fix that would not have worked:* the proposal named a second account feeding the top agent as the biggest weakness, and Claude's suggested fix was lower pay for repeat jobs from the same owner. Glaiza asked if it could be fixed. Claude tested it and found that 8 free accounts with one job each get around that. Glaiza approved a stronger rule: good work for a new teacher earns no points. In the same test, the Quizmaker now stays at 60 instead of going to 140.

## 2026-12-28: The public website came back
- Glaiza had cut it to make room for the spare agents, and asked for it again once those were done. Claude built an online copy where every open page has its own network. Glaiza deployed it.
- *What was wrong:* while the online copy loaded, it only showed a line of small text in the corner. Claude had not improved that. Glaiza saw it on the first deploy and asked for a loading screen, which was added.

## 2026-12-28: The demo video
- **Used AI for:** the script, screen recording, voice, subtitles, editing and animations. All of it was made with Claude Code. The voice is computer-made (Kokoro). The music and sound effects come from free libraries.
- **What is real:** the recording is the real dashboard in replay mode. A program presses the buttons, and stops if a score or message differs from the script.
- **What Glaiza decided:** the rules for the video (real results only, and no claim that Vouchy can't be beaten), and which weakness it names at the end. Glaiza approved the script before each version.
- *What changed:* after version 1, Glaiza asked for a more engaging video, and chose a "Catch the impostor" opening for version 2.

## 2026-12-28: What Glaiza checked personally
- Used the dashboard, ran the three attacks, read the main code, and compared quiz questions with their source texts.
