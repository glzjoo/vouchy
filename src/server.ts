import { createServer } from 'node:http';
import { join } from 'node:path';
import { createServer as createVite } from 'vite';
import { createApp } from './app.ts';
import { loadEnv } from './env.ts';
import { chooseClients } from './llm/client.ts';
import { Stage } from './stage.ts';

const ROOT = join(import.meta.dirname, '..');
const REPLAY_DELAY_MS = 2_500;

loadEnv();
const port = Number(process.env.PORT ?? 3000);
// Check the port before anything else, because starting the stage replaces the database of a dashboard that is already running.
if (await portIsTaken(port)) stopPortTaken();

const llm = chooseClients();
const stage = new Stage({
  llm,
  replayDelayMs: REPLAY_DELAY_MS,
  dbPath: join(ROOT, 'data/dashboard.db'),
  keysFolder: join(ROOT, 'data/keys'),
});
try {
  await stage.ready;
} catch (error) {
  // Windows refuses to replace a file that another program has open.
  const { code } = error as NodeJS.ErrnoException;
  if (code !== 'EPERM' && code !== 'EBUSY') throw error;
  stop('Cannot replace data/dashboard.db. Another dashboard is probably still running. Stop it with Ctrl+C and try again.');
}

const app = createApp(stage);
const server = createServer(app);
// Vite serves the dashboard from web/ on the same port, so there is one program to start and nothing to build.
const vite = await createVite({ configFile: join(ROOT, 'web/vite.config.ts'), server: { middlewareMode: true, ws: { server } } });
app.use(vite.middlewares);

// Another program can still take the port while the demo data and Vite are loading.
server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') stopPortTaken();
  throw error;
});
// Only this computer can reach it. There is no login.
server.listen(port, '127.0.0.1', () => {
  console.log(`Dashboard: http://localhost:${port}  (${llm.mode} mode)`);
});

function portIsTaken(port: number): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', (error: NodeJS.ErrnoException) => (error.code === 'EADDRINUSE' ? resolve(true) : reject(error)));
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(false)));
  });
}

function stopPortTaken(): never {
  stop(`Port ${port} is already in use. If the dashboard is already running, open http://localhost:${port}, or stop it with Ctrl+C and try again. If another program uses the port, set PORT to another number.`);
}

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}
