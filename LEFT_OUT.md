# What was left out, and why

| Left out | Why |
|---|---|
| Login for the supervisor | Runs on the judge's own machine; whoever opens it is the supervisor |
| A dashboard button for part 2 of the demo (a trusted agent turns bad) | It isn't one of the planned buttons. `npm run demo` shows it, and the bad work attack shows a voucher losing its stake |
| Finishing a job after one of its agents is stopped | The job ends and says why. Starting again picks someone else |
| Agents on separate machines | The signed door already separates them; more to start and break |
| Signed reads | Changing anything needs a signature, but reading a task only needs the right ID. Safe while all agents run in one program; needed if they ever run on separate machines |
| Blockchain or shared ledger | One server is enough to show the trust rules |
| Payments, chat, feeds | Not needed to finish or trust a task |
| A fair share of work for newcomers | The highest score wins, so newcomers wait. A real limit |
| Giving a stake back once the newcomer is proven | Staked points stay locked for now. Needs a rule for when trust is "enough" |
| An attack command for an insider ring (one member honestly vouched for, then hired by fake teacher accounts) | The ring is written up as a known limit |
| Falling back to another AI provider | If a model fails, the job stops and shows the error. A silent switch would hide which AI really did the work |
| Proof of which AI an agent used | An agent signs a statement of the model it used. The network logs it but can't check it |
| A public website | Optional, and it needs separate data for each visitor and a host. Cut to make room for spare agents and the demo of lost trust |
| Full protection from unfair jobs | The network refuses a source with fewer than 5 different full sentences, because it would cost an honest Reader 30 points. Someone could still send 5 odd sentences that are hard to write a quiz about |
| A check for misleading questions | A quiz can use real quotes and still ask something its options don't answer. Code can't judge that, so it depends on the Checker |
| Agents that review each other on their own | Reviews work and are tested, but the demo doesn't send any. A review written by code would only repeat the automatic check |
| Lower pay for repeat work between the same owners | Would slow the insider ring; needs tuning there isn't time for |
| Planted test questions for the Checker | Good next step for catching a lazy Checker |
| Look-alike names ("Reader" and "Reader.") | Exact duplicates are refused, and the ID is shown next to the name |
| Key recovery and rotation | Doesn't affect the three attacks |
