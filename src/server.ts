import express, { Application, Request, Response } from 'express';
import path from 'path';
import { errorHandler } from './middleware/error';
import healthRouter from './routes/health';
import scanRouter from './routes/scan';
import logger from './utils/logger';
import { getEnv } from './config/env';

const env = getEnv();

function createApp(): Application {
  const app = express();

  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  app.use((req, _res, next) => {
    req.requestId = `req_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    next();
  });

  app.use((req, _res, next) => {
    logger.info({
      msg: `${req.method} ${req.path}`,
      method: req.method,
      path: req.path,
      query: req.query,
    });
    next();
  });

  app.get('/openapi.json', (_req, res) => {
    res.sendFile(path.join(__dirname, 'openapi.json'));
  });

  app.use(['/health', '/v1/health'], healthRouter);
  app.use('/v1', scanRouter);

  app.use('*', (req: Request, res: Response) => {
    res.status(404).json({
      error: 'Not Found',
      code: 'ROUTE_NOT_FOUND',
      details: { path: req.path },
    });
  });

  app.use(errorHandler);

  return app;
}

export function startServer(): void {
  const app = createApp();

  const port = env.PORT;
  const host = process.env.HOST || '0.0.0.0';

  const server = app.listen(port, host, () => {
    logger.info(`Server listening on http://${host}:${port}`);
    logger.info(`Environment: ${env.NODE_ENV}`);
  });

  const shutdown = (signal: string) => {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    server.close(() => {
      logger.info('Server closed');
      process.exit(0);
    });

    setTimeout(() => {
      logger.error('Could not close connections in time, forcefully shutting down');
      process.exit(1);
    }, 10_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  process.on('uncaughtException', (err) => {
    logger.error({ msg: 'Uncaught Exception', error: err });
    shutdown('uncaughtException');
  });

  process.on('unhandledRejection', (reason: any) => {
    logger.error({ msg: 'Unhandled Rejection', reason });
    shutdown('unhandledRejection');
  });
}

export { createApp };
