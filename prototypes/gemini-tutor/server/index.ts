import http from 'node:http';
import { createApp } from './app.js';
import { getServerConfig } from './env.js';
import { attachLiveWebSocketRelay } from './liveTransport.js';

const cfg = getServerConfig();
const app = createApp();
const server = http.createServer(app);

attachLiveWebSocketRelay(server, '/api/live');

server.listen(cfg.port, '0.0.0.0', () => {
  console.log(
    `[gemini-tutor] listening on http://0.0.0.0:${cfg.port} | geminiConfigured=${Boolean(cfg.geminiApiKey)} | liveModel=${cfg.liveModel} | decisionModel=${cfg.decisionModel}`,
  );
});
