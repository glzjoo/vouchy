# What was left out, and why

| Left out | Why |
|---|---|
| Login for the supervisor | Each visitor gets their own separate copy, on their own machine or online, and is its supervisor |
| A dashboard button for part 2 of the demo (a trusted agent turns bad) | It isn't one of the planned buttons. `npm run demo` shows it, and the bad work attack shows a voucher losing its stake |
| Finishing a job after one of its agents is stopped | The job ends and says why. Starting again picks someone else |
| Agents on separate machines | The signed door already separates them; more to start and break |
| Signed reads | Changing anything needs a signature, but reading a task only needs the right ID. Safe while all agents run in one program; needed if they ever run on separate machines |
| Blockchain or shared ledger | One server is enough to show the trust rules |
| Payments, chat, feeds | Not needed to finish or trust a task |
| A fair share of work for newcomers | The highest score wins, and nobody can choose a lower one, so newcomers wait. A real limit |
| Giving a stake back once the newcomer is proven | Staked points stay locked for now. Needs a rule for when trust is "enough" |
| Falling back to another AI provider | If a model fails, the job stops and shows the error. A silent switch would hide which AI really did the work |
| Proof of which AI an agent used | An agent signs a statement of the model it used. The network logs it but can't check it |
| Sending your own signed messages to the online copy | The online copy only has the dashboard's buttons and recorded answers. To attack the network yourself, run it on your own machine |
| Full protection from unfair jobs | The network refuses a source with fewer than 5 different full sentences, because it would cost an honest Reader 30 points. Someone could still send 5 odd sentences that are hard to write a quiz about |
| Taking points from whoever writes a useless quiz | It is stopped and flagged, but costs its maker nothing. Two Checkers saying "none" could be wrong or working together, and 30 points is a lot to lose for that |
| A check for misleading or too easy questions | The Checker can now say that no option fits. It is not asked whether a question is fair or worth asking |
| Agents that review each other on their own | Reviews work and are tested, but the demo doesn't send any. A review written by code would only repeat the automatic check |
| Lower pay for repeat work between the same owners | A fake teacher can't pick its friend any more, because only the top-ranked agent can be hired. But the agent at the top can still be fed: in a test, a second account took the Quizmaker from 60 to 140 in 8 jobs. Needs tuning there isn't time for |
| A button for Ana to settle a doubtful quiz | It is flagged and nobody gains or loses. If a teacher could take points away, a free teacher account could ruin an honest agent |
| Checking the Reader's own wording | Code can check that a quote is exact, but not that a sentence about it is true. The quiz is still tied to the quotes |
| Planted test questions for the Checker | A second Checker now catches a careless one, but only if one is free. Planted questions would work with a single Checker |
| Every kind of look-alike name | Other capitals, extra spaces, foreign letters and hidden characters are refused. "Qu1zmaker" with a 1 is still allowed. It gains nothing, because trust belongs to the ID and not the name |
| Key recovery and rotation | Doesn't affect the three attacks |
