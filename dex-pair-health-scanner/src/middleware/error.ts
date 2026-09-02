import { Request, Response, NextFunction } from 'express';
import logger from '../utils/logger';

export function errorHandler(
  err: Error,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const requestId = req.requestId || `${req.method} ${req.path}`;

  logger.error({
    msg: err.message,
    stack: err.stack,
    requestId,
    path: req.path,
    method: req.method,
    errorName: err.name,
    hasErrorsArray: Array.isArray((err as any).errors),
  });

  if (err && (err.name === 'ZodError' || Array.isArray((err as any).errors))) {
    const zodError = err as any;
    res.status(400).json({
      error: 'Invalid request',
      details: zodError.errors,
    });
    return;
  }

  res.status(500).json({
    error: 'Internal Server Error',
  });
}
