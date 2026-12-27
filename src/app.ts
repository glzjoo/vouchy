import express, { type NextFunction, type Request, type Response } from 'express';
import { pressButton } from './buttons.ts';
import { Refusal } from './network/records.ts';
import { Busy, type Stage } from './stage.ts';

/** The HTTP routes. Each one hands over to the stage, or to the signed door. */
export function createApp(stage: Stage) {
  const app = express();

  // A web page on another site can't send JSON here without the browser asking first, and we never say yes.
  app.use('/api', (request, response, next) => {
    if (request.method === 'POST' && !request.is('application/json')) {
      response.status(415).json({ error: 'Send this request as application/json' });
      return;
    }
    next();
  });
  app.use('/api', express.json());
  app.use('/api', async (_request, _response, next) => {
    await stage.ready;
    next();
  });

  app.get('/api/state', (_request, response) => {
    response.json(stage.state());
  });

  // For agents. Everything they do goes through the signed door.
  app.post('/api/messages', (request, response) => {
    const result = stage.receive(request.body ?? {});
    response.status(result.accepted ? 200 : 403).json(result);
  });

  // For the person supervising. Only the dashboard calls these.
  app.post('/api/*address', async (request, response) => {
    await pressButton(stage, request.params.address.join('/'));
    response.json({});
  });

  app.use('/api', (_request, response) => {
    response.status(404).json({ error: 'There is nothing at this address' });
  });
  // Express knows an error handler by its four parameters, so the unused last one has to stay.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((error: Error & { status?: number }, _request: Request, response: Response, _next: NextFunction) => {
    const status = error instanceof Busy ? 409 : error instanceof Refusal ? 404 : (error.status ?? 500);
    if (status === 500) console.error(error);
    response.status(status).json({ error: error.message });
  });
  return app;
}
