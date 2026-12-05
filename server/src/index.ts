import http from 'node:http';
import { createApp } from './app.js';
import { getServerConfig } from './env.js';
import { attachLiveWebSocketRelay } from './liveTransport.js';

const cfg = getServerConfig();
const app = createApp();
const server = http.createServer(app);
const wss = attachLiveWebSocketRelay(server, ['/api/live', '/ws/live']);

server.listen(cfg.port, '0.0.0.0', () => {
  console.log(
    `[math-in-motion-server] listening on http://0.0.0.0:${cfg.port} | mode=${cfg.geminiApiKey ? 'live' : 'demo'} | live=${cfg.liveModel} | decisions=${cfg.decisionModel} | text=${cfg.textTutorModel} | static=${cfg.clientDistDir}`,
  );
});

const shutdown = (signal: string) => {
  console.log(`[math-in-motion-server] received ${signal}, shutting down gracefully...`);
  wss.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
