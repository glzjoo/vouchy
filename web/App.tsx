import { useCallback, useEffect, useState } from 'react';
import type { DashboardState } from '../src/stage.ts';
import { Activity } from './Activity.tsx';
import { AgentDetails, Agents } from './Agents.tsx';
import { getState, press } from './api.ts';
import { Header, TaskBar } from './Controls.tsx';
import { AttackBar, OpenReport, Results } from './Results.tsx';
import { startTour } from './tour.ts';
import { isFirstVisit, Welcome } from './Welcome.tsx';

const POLL_MS = 500;

export function App() {
  const [state, setState] = useState<DashboardState | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [openAgentId, setOpenAgentId] = useState<string | null>(null);
  const [welcomeOpen, setWelcomeOpen] = useState(isFirstVisit);

  const refresh = useCallback(async () => {
    try {
      setState(await getState());
      return true;
    } catch {
      setProblem('The dashboard can\'t reach the server. Check that "npm run dev" is still running.');
      return false;
    }
  }, []);

  useEffect(() => {
    let timer: number;
    let closed = false;
    let wasDown = false;
    const poll = async () => {
      const reached = await refresh();
      if (reached && wasDown) setProblem(null);
      wasDown = !reached;
      if (!closed) timer = window.setTimeout(poll, POLL_MS);
    };
    void poll();
    return () => {
      closed = true;
      window.clearTimeout(timer);
    };
  }, [refresh]);

  const act = async (path: string) => {
    setProblem(null);
    try {
      await press(path);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
    await refresh();
  };

  const takeTour = () => {
    setWelcomeOpen(false);
    window.setTimeout(startTour); // After the welcome has closed.
  };

  if (!state) return <main className="p-6">{problem ?? 'Loading the agents'}</main>;
  const openAgent = state.agents.find(({ agentId }) => agentId === openAgentId);

  return (
    <main className="dashboard">
      <Header state={state} act={act} showWelcome={() => setWelcomeOpen(true)} />
      <div className="workspace">
        <TaskBar state={state} problem={problem} act={act}><OpenReport run={state.run} /></TaskBar>
        <Agents state={state} act={act} open={setOpenAgentId} />
        <Results run={state.run} />
        <AttackBar running={state.run?.status === 'running'} act={act} />
      </div>
      <Activity items={state.activity} />
      {openAgent && <AgentDetails agent={openAgent} close={() => setOpenAgentId(null)} />}
      {welcomeOpen && <Welcome close={() => setWelcomeOpen(false)} takeTour={takeTour} />}
    </main>
  );
}
