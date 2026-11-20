import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';

declare module 'express' {
  interface Request {
    requestId?: string;
  }
}

const SAFE_ID = /^[A-Za-z0-9-]{8,64}$/;

/** Har request ko ek ID: logs, audit aur error response ko jodne ke liye (X-Request-Id). */
@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const incoming = req.header('x-request-id');
    const id = incoming && SAFE_ID.test(incoming) ? incoming : `req_${randomUUID()}`;
    req.requestId = id;
    res.setHeader('X-Request-Id', id);
    next();
  }
}
