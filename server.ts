import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { loadConfig } from './src/bot/config/env';
import { createLogger } from './src/bot/config/logger';
import { BotEngine } from './src/bot/engine';
import { OperatorAuthService } from './src/bot/server/auth';
import { attachWebSocketServer, registerApiRoutes } from './src/bot/server/routes';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function main() {
  const config = loadConfig(process.env);
  const logger = createLogger(config.logLevel);
  const engine = new BotEngine(config, logger);
  const auth = new OperatorAuthService(engine.db, config.botAuthToken);

  await engine.start();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  // Register Bot REST API routes
  registerApiRoutes(app, engine, auth);

  const server = http.createServer(app);
  const wss = attachWebSocketServer(server, engine, auth);

  if (config.nodeEnv !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(config.port, '0.0.0.0', () => {
    logger.info(
      {
        port: config.port,
        env: config.tradingEnv,
        mode: config.marketMode,
        symbols: config.symbols,
      },
      'Aegis Binance Bot server listening'
    );
  });

  // Graceful shutdown (M7)
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Received shutdown signal; stopping bot cleanly...');
    wss.close();
    server.close();
    await engine.shutdown();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Fatal startup error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
