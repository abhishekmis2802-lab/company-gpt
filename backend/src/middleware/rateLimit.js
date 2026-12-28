import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

const make = (windowMs, limit, message) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => env.nodeEnv === 'test',
    message: { success: false, error: { message } },
  });

export const globalLimiter = make(60_000, 300, 'Too many requests, please slow down.');
export const loginLimiter = make(15 * 60_000, 10, 'Too many login attempts. Try again in 15 minutes.');
export const chatLimiter = make(60_000, 12, 'You are sending messages too quickly. Please wait a moment.');
export const uploadLimiter = make(60_000, 20, 'Too many uploads. Please wait a moment.');
