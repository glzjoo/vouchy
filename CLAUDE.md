# Agent network (Dumroo Hackathon 2026, Problem 2)

Three AI agents find each other, prove who they are, finish one task together, and survive three attacks.
Hard deadline: 28 Dec 2026, 9:30 PM Philippine time. Feature freeze: 5:30 PM. Submit by 8:00 PM.

## What the judges score
- Teamwork and discovery 25, trust and safety with the three attacks 25, code quality 20, original thinking 15, demo and explanation with the AI log 15.
- Judges run each attack themselves. An attack that gets through and is reported honestly scores better than one that is hidden.
- In the final I explain this code live and change it on a 15-minute call. Prefer plain code I can read aloud over clever code.

## What gets submitted
- Required: public GitHub repo, demo video link, one-page proposal (PDF or DOCX, up to 5 MB), resume (PDF or DOCX, up to 5 MB).
- Optional: short notes to reviewers, live project URL.
- An agent records the demo video from the dashboard in replay mode at 1280x660. Keep button labels stable, and tell me if one has to change after feature freeze.
- `submission/` holds the brief, proposal and resume. It is gitignored because the repo will be public.

## Commands
- `npm run demo`: three agents finish the task, no API key needed (replay mode)
- `npm run attack:impersonation`, `npm run attack:fake-reviews`, `npm run attack:bad-work`
- `npm run dev`: server and dashboard on http://localhost:3000
- `npm run check`: typecheck, lint and tests. Nothing is done until this passes.

## Decisions already made
- TypeScript everywhere. Node server, SQLite file, React + Vite + Tailwind dashboard. No Firebase, Docker or cloud account needed to run it: a judge must be able to clone and go. A hosted copy is optional and replay-only.
- Identity uses Ed25519 from Node's built-in `crypto`. No blockchain and no custom cryptography.
- Every model call goes through one `LlmClient` interface with two modes: `live` (keys in `.env`) and `replay` (recorded responses in `fixtures/`, no keys). The screen and the logs always show which mode is on, and which provider and model did the work.
- Both Readers and both Quizmakers use Gemini `gemini-3.8-flash`. Checker uses Groq `openai/gpt-oss-120b`. Checker B uses Groq `qwen/qwen3.8-27b`. `src/llm/config.ts` is the only place this is set.
- Two adapters only, Gemini and Groq. Groq always uses strict JSON schema output.
- On a rate limit, wait and retry the same model once, then show the error. Never swap models silently.
- All tests use replay or a fake connection. Live mode is only for making recordings.
- Trust decisions are ordinary code. A model never sets a reputation score.

## Rules
- Made-up data and test accounts only. Agents never contact real people, spend money or post publicly.
- Never commit `.env`, API keys, private keys or anything in `submission/`. Agent keys are generated on first run into a gitignored folder.
- Do not add features outside the current prompt. Put ideas in `LEFT_OUT.md` with one line on why.
- When I correct you or reject something, add a dated line to `AI_LOG.md`: what you did, what was wrong, what changed. Record only what happened.

## Gotchas
- Both providers limit requests per minute, so calls wait in a queue, one per model. Groq lets Qwen write only 1,000 tokens a minute and counts the maximum we ask for, so `groq.ts` caps it at 900.
- A recording only counts for the provider and model that made it. After changing a prompt, source text or model, run `npm run record` (needs both keys), then the three attack commands.
- Verify a signature over the exact bytes that were signed. Do not re-serialize the JSON first.
