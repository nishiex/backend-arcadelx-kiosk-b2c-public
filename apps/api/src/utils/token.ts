import jwt from 'jsonwebtoken';
import type { StringValue } from 'ms';
import crypto from 'crypto';
import { env } from '../config/env';
import type { Response } from 'express';

// Non-credential routing hint (value "1", carries no authority). The web app
// reads it server-side to send logged-out visitors straight to /login instead of
// rendering a dashboard that bounces them. It outlives the 15m access cookie, so
// a still-valid 7d refresh session never looks logged out.
const SESSION_HINT_COOKIE = 'has_session';

const cookieOptions = {
  httpOnly: true,
  secure: env.NODE_ENV === 'production',
  sameSite: 'strict' as const,
};
const refreshCookiePath = `${env.API_PUBLIC_PREFIX.replace(/\/$/, '')}/auth/refresh`;

function expiryToMs(expiry: string): number {
  const match = /^(\d+(?:\.\d+)?)([mhd])$/i.exec(expiry);

  if (!match) {
    throw new Error(`Invalid expiry format: ${expiry}`);
  }

  const value = match[1];
  const unit = match[2];

  if (!value || !unit) {
    throw new Error(`Invalid expiry format: ${expiry}`);
  }

  switch (unit.toLowerCase()) {
    case "m":
      return Number(value) * 60 * 1000;
    case "h":
      return Number(value) * 60 * 60 * 1000;
    case "d":
      return Number(value) * 24 * 60 * 60 * 1000;
    default:
      throw new Error(`Invalid expiry unit: ${unit}`);
  }
}



export const generateTokens = (userId: string, organizationAccessVersion = 0) => {
  const accessToken = jwt.sign({ id: userId, organizationAccessVersion }, env.ACCESS_SECRET_TOKEN, { expiresIn: env.ACCESS_EXPIRY as StringValue});
  const refreshToken = jwt.sign({ id: userId }, env.REFRESH_SECRET_TOKEN, { expiresIn: env.REFRESH_EXPIRY as StringValue, jwtid: crypto.randomUUID() });
  return { accessToken, refreshToken };
};

export const hashToken = (token: string) => {
  return crypto.createHash('sha256').update(token).digest('hex');
};

export const setTokenCookies = (res: any, accessToken: string, refreshToken: string) => {

  const ACCESS_COOKIE_EXPIRY = expiryToMs(env.ACCESS_EXPIRY);
  const REFRESH_COOKIE_EXPIRY = expiryToMs(env.REFRESH_EXPIRY);
  
  // Access token cookie (shorter lifespan handled by JWT expiry, but we can set maxAge too)
  res.cookie('access_token', accessToken, { ...cookieOptions, maxAge: ACCESS_COOKIE_EXPIRY }); 
  // Refresh token cookie
  res.cookie('refresh_token', refreshToken, { ...cookieOptions, path: refreshCookiePath, maxAge: REFRESH_COOKIE_EXPIRY });
  res.cookie(SESSION_HINT_COOKIE, '1', { ...cookieOptions, path: '/', maxAge: REFRESH_COOKIE_EXPIRY }); 
};

export const clearTokenCookies = (res: Response) => {
  res.clearCookie('access_token', { ...cookieOptions, path: '/' });
  res.clearCookie('refresh_token', { ...cookieOptions, path: refreshCookiePath });
  res.clearCookie(SESSION_HINT_COOKIE, { ...cookieOptions, path: '/' });
};
