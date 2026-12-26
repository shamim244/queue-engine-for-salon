import crypto from 'node:crypto';

export interface WalkinTokenPayload {
  ticketId: string;
  salonId: string;
  phone?: string | null;
  exp: number;
  kid: string;
}

const DEFAULT_TTL_SECONDS = 24 * 60 * 60; // 24 hours
const KEY_ID = 'walkin-v1';

export function resolveWalkinSigningSecret(env: Record<string, string | undefined> = process.env): string {
  const direct = env.WALKIN_TOKEN_SECRET?.trim() || env.SESSION_SECRET?.trim() || '';
  if (direct) return direct;

  const base = env.JWT_SECRET?.trim() || env.AUTH_SECRET?.trim() || '';
  if (base) {
    return crypto.createHmac('sha256', base).update('walkin-token-v1').digest('hex');
  }

  if (env.NODE_ENV === 'production') {
    throw new Error(
      'WALKIN_TOKEN_SECRET, SESSION_SECRET, JWT_SECRET, or AUTH_SECRET must be set in production.'
    );
  }
  console.warn(
    '[walkin-token] No signing secret set (WALKIN_TOKEN_SECRET/SESSION_SECRET/JWT_SECRET/AUTH_SECRET); using ephemeral CSPRNG secret for this process.'
  );
  return crypto.randomBytes(32).toString('hex');
}

const SIGNING_SECRET = resolveWalkinSigningSecret(process.env);

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function sign(data: string): Buffer {
  return crypto.createHmac('sha256', SIGNING_SECRET).update(data).digest();
}

export function issueWalkinToken(payload: {
  ticketId: string;
  salonId: string;
  phone?: string | null;
  ttlSeconds?: number;
}): string {
  const ticketId = typeof payload.ticketId === 'string' ? payload.ticketId.trim() : '';
  const salonId = typeof payload.salonId === 'string' ? payload.salonId.trim() : '';
  if (!ticketId || !salonId) {
    throw new Error('ticketId and salonId are required to issue a walk-in token');
  }

  const ttl =
    typeof payload.ttlSeconds === 'number' && Number.isFinite(payload.ttlSeconds)
      ? Math.floor(payload.ttlSeconds)
      : DEFAULT_TTL_SECONDS;
  const nowSec = Math.floor(Date.now() / 1000);
  const claims: WalkinTokenPayload = {
    ticketId,
    salonId,
    ...(payload.phone ? { phone: payload.phone.trim() } : {}),
    exp: nowSec + ttl,
    kid: KEY_ID,
  };

  const headerB64 = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT', kid: KEY_ID }));
  const payloadB64 = base64UrlEncode(JSON.stringify(claims));
  const signingInput = `${headerB64}.${payloadB64}`;
  const sigB64 = base64UrlEncode(sign(signingInput));
  return `${signingInput}.${sigB64}`;
}

export function verifyWalkinToken(
  token: string
): { valid: true; payload: WalkinTokenPayload } | { valid: false; reason: string } {
  if (typeof token !== 'string') {
    return { valid: false, reason: 'missing_token' };
  }
  const trimmed = token.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts.some((p) => !p || !/^[A-Za-z0-9_-]+$/.test(p))) {
    return { valid: false, reason: 'malformed_token' };
  }

  const [headerB64, payloadB64, sigB64] = parts;
  let header: any;
  let payload: any;
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return { valid: false, reason: 'invalid_encoding' };
  }

  if (!header || header.alg !== 'HS256' || header.typ !== 'JWT') {
    return { valid: false, reason: 'invalid_header' };
  }

  const expectedSig = sign(`${headerB64}.${payloadB64}`);
  let providedSig: Buffer;
  try {
    providedSig = Buffer.from(sigB64, 'base64url');
  } catch {
    return { valid: false, reason: 'invalid_signature' };
  }

  if (
    providedSig.length !== expectedSig.length ||
    !crypto.timingSafeEqual(providedSig, expectedSig)
  ) {
    return { valid: false, reason: 'invalid_signature' };
  }

  if (!payload || typeof payload !== 'object') {
    return { valid: false, reason: 'invalid_payload' };
  }
  if (typeof payload.ticketId !== 'string' || !payload.ticketId.trim()) {
    return { valid: false, reason: 'missing_ticket_id' };
  }
  if (typeof payload.salonId !== 'string' || !payload.salonId.trim()) {
    return { valid: false, reason: 'missing_salon_id' };
  }
  if (typeof payload.kid !== 'string' || payload.kid !== KEY_ID || header.kid !== payload.kid) {
    return { valid: false, reason: 'invalid_kid' };
  }
  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) {
    return { valid: false, reason: 'missing_exp' };
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.exp <= nowSec) {
    return { valid: false, reason: 'token_expired' };
  }
  if (payload.phone !== undefined && payload.phone !== null && typeof payload.phone !== 'string') {
    return { valid: false, reason: 'invalid_phone' };
  }

  return {
    valid: true,
    payload: {
      ticketId: payload.ticketId,
      salonId: payload.salonId,
      ...(payload.phone ? { phone: payload.phone } : {}),
      exp: payload.exp,
      kid: payload.kid,
    },
  };
}

function getHeaderCaseInsensitive(
  headers: Record<string, string | undefined> | undefined,
  name: string
): string | null {
  if (!headers) return null;
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target && typeof v === 'string' && v.trim()) {
      return v.trim();
    }
  }
  return null;
}

export function extractWalkinToken(headers: Record<string, string | undefined>): string | null {
  const explicit = getHeaderCaseInsensitive(headers, 'x-walkin-token');
  if (explicit) return explicit;

  const authHeader = getHeaderCaseInsensitive(headers, 'authorization');
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (token) return token;
  }
  return null;
}
