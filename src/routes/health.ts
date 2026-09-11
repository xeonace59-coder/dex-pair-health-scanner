import { Router, Request, Response } from 'express';
import { HealthResponse } from '../types/index';
import { asyncHandler } from '../utils/async';

const router = Router();

router.get(
  ['/', '/health'],
  asyncHandler((_req: Request, res: Response<HealthResponse>) => {
    const response: HealthResponse = {
      status: 'ok',
      timestamp: Date.now(),
    };
    res.json(response);
  })
);

export default router;
