import 'express';
import { PaymentContext } from './index';

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      payment?: PaymentContext;
    }
  }
}
