/**
 * Buying tokens. Two providers:
 * - test: a checkout inside the app that imitates a mobile-money approval. No money moves. Used when no OPTGateway key is set.
 * - optgateway: OPTGateway (Enywork, Kinshasa), its hosted payment page (docs.optgateway.com, "Méthode 2").
 *   The member pays on OPTGateway's page with M-Pesa, Orange Money, Airtel Money, Afrimoney, illicocash or a card,
 *   then comes back to the app. Tokens are added on the signed webhook, or when the app comes back and the server
 *   reads the session's real status from OPTGateway.
 *
 * Settings: OPTGATEWAY_KEY (sk_test_… or sk_live_…; OPTGATEWAY_API_KEY also read), OPTGATEWAY_WEBHOOK_SECRET (whsec_…),
 * OPTGATEWAY_API_URL (default https://pay.optgateway.com), OPTGATEWAY_METHODS (default mobile_money,illicocash,card).
 * A live key is refused unless PAYMENTS_LIVE=1: real money only on Kinshasa Flow's decision.
 */
import crypto from 'node:crypto';
import type { Payment } from './wallet.ts';

/** What OPTGateway says about a payment: our payment id (the reference), and whether it is paid or over. */
export interface ProviderStatus { id: string; state: 'paid' | 'failed' | 'pending'; amount: number; currency: string }

export interface PaymentProvider {
  id: 'test' | 'optgateway';
  /** True only when real money moves. */
  live: boolean;
  /** Starts the payment. The test provider answers with an in-app checkout; OPTGateway with its hosted page. */
  start(p: Payment, returnUrl: string): Promise<{ checkoutUrl: string | null }>;
  /** Asks the provider for a checkout session's real status (used when the member comes back to the app). */
  retrieve?(sessionId: string): Promise<ProviderStatus | null>;
  /** Checks a webhook's signature and reads which payment it is about. Null when the signature is wrong or too old;
   *  { ignore: true } for a signed event that is not about a token purchase. */
  webhook?(rawBody: string, headers: Record<string, string | string[] | undefined>, nowMs?: number): ProviderStatus | { ignore: true } | null;
}

export const testProvider: PaymentProvider = { id: 'test', live: false, async start() { return { checkoutUrl: null }; } };

/** +243 format for a Congolese number typed as 08…, 8…, 243… or +243…. */
export function intlPhone(raw: string): string {
  const d = raw.replace(/\D/g, '');
  if (raw.trim().startsWith('+')) return `+${d}`;
  if (d.startsWith('243')) return `+${d}`;
  if (d.startsWith('0')) return `+243${d.slice(1)}`;
  return `+243${d}`;
}

/** OPTGateway-Signature: t=TIMESTAMP,v1=HEX, an HMAC-SHA256 of "TIMESTAMP.RAW_BODY" with the webhook secret. */
export function verifySignature(raw: string, header: string, secret: string, nowMs = Date.now(), toleranceS = 300): boolean {
  const parts = Object.fromEntries(header.split(',').map(s => s.trim().split('=') as [string, string]));
  const t = Number(parts.t), v1 = parts.v1 ?? '';
  if (!Number.isFinite(t) || !/^[0-9a-f]{64}$/i.test(v1)) return false;
  if (Math.abs(nowMs / 1000 - t) > toleranceS) return false;
  const want = crypto.createHmac('sha256', secret).update(`${parts.t}.${raw}`).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(want, 'hex'), Buffer.from(v1, 'hex'));
}

const SESSION_STATE: Record<string, ProviderStatus['state']> = { completed: 'paid', expired: 'failed', cancelled: 'failed', open: 'pending' };
const EVENT_STATE: Record<string, ProviderStatus['state']> = {
  'checkout.session.completed': 'paid', 'payment.succeeded': 'paid',
  'checkout.session.expired': 'failed', 'checkout.session.cancelled': 'failed',
  'payment.failed': 'failed', 'payment.expired': 'failed', 'payment.cancelled': 'failed',
};

export function optgatewayProvider(env: NodeJS.ProcessEnv, log: (m: string) => void = console.warn): PaymentProvider | null {
  const key = env.OPTGATEWAY_KEY || env.OPTGATEWAY_API_KEY, secret = env.OPTGATEWAY_WEBHOOK_SECRET ?? '';
  const base = (env.OPTGATEWAY_API_URL || 'https://pay.optgateway.com').replace(/\/$/, '');
  if (!key) return null;
  const live = key.startsWith('sk_live_');
  if (live && env.PAYMENTS_LIVE !== '1') { log('OPTGateway: live key ignored because PAYMENTS_LIVE is not 1; payments stay on the test checkout.'); return null; }
  if (!secret) log('OPTGateway: OPTGATEWAY_WEBHOOK_SECRET missing; payments are confirmed only when members come back to the app.');
  const methods = (env.OPTGATEWAY_METHODS || 'mobile_money,illicocash,card').split(',').map(s => s.trim()).filter(Boolean);
  const call = (path: string, init: RequestInit = {}) => fetch(`${base}${path}`, {
    ...init, signal: AbortSignal.timeout(15_000),
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, ...(init.headers ?? {}) },
  });
  const status = (s: { reference?: string; status?: string; amount?: string | number; currency?: string }, state: ProviderStatus['state']): ProviderStatus | null =>
    s.reference ? { id: String(s.reference), state, amount: Number(s.amount), currency: String(s.currency) } : null;

  return {
    id: 'optgateway', live,
    async start(p, returnUrl) {
      const body = (m: string[]) => JSON.stringify({
        amount: String(p.amount), currency: p.currency, reference: p.id, methods: m,
        description: `Kinshasa Flow · ${p.tokens} jetons`, return_url: returnUrl, cancel_url: returnUrl,
        customer: { phone: intlPhone(p.phone) }, metadata: { app: 'kinshasa-flow', pack: p.pack, tokens: p.tokens }, expires_in_minutes: 30,
      });
      let r = await call('/v1/checkout/sessions', { method: 'POST', body: body(methods) });
      if (r.status === 400) {
        // A method not active on the account: try again with the ones OPTGateway says are active.
        const e = await r.json().catch(() => null) as { error?: { code?: string; details?: { available_methods?: string[] } } } | null;
        const ok = e?.error?.details?.available_methods;
        if (e?.error?.code !== 'method_not_available' || !ok?.length) throw new Error(`OPTGateway 400 ${e?.error?.code ?? ''}`);
        r = await call('/v1/checkout/sessions', { method: 'POST', body: body(ok) });
      }
      if (!r.ok) throw new Error(`OPTGateway ${r.status}`);
      const j = await r.json() as { url?: string };
      if (!j.url?.startsWith('https://')) throw new Error('OPTGateway: no payment page');
      return { checkoutUrl: j.url };
    },
    async retrieve(sessionId) {
      if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return null;
      const r = await call(`/v1/checkout/sessions/${encodeURIComponent(sessionId)}`);
      if (!r.ok) return null;
      const s = await r.json() as { reference?: string; status?: string; amount?: string; currency?: string };
      return status(s, SESSION_STATE[s.status ?? ''] ?? 'pending');
    },
    webhook(raw, headers, nowMs = Date.now()) {
      if (!secret) return null;
      if (!verifySignature(raw, String(headers['optgateway-signature'] ?? ''), secret, nowMs)) return null;
      const ev = JSON.parse(raw) as { type?: string; data?: { reference?: string; amount?: string; currency?: string; metadata?: { app?: string } } };
      const state = EVENT_STATE[ev.type ?? ''];
      if (!state || !ev.data) return { ignore: true };
      return status(ev.data, state) ?? { ignore: true };
    },
  };
}
