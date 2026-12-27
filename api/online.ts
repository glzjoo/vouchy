import { createServer } from 'node:http';
import { serveVisitors } from '../src/online.ts';

// Vercel starts this file. It only answers the dashboard's own connection. "npm run dev" doesn't use it.
const server = createServer((_request, response) => {
  response.writeHead(426, { 'content-type': 'text/plain' }).end('Open the dashboard instead.');
});
serveVisitors(server, 2_500);

export default server;
