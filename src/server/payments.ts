/**
 * Buying tokens. Two providers:
 * - test: a checkout inside the app that imitates a mobile-money approval. No money moves. This is the default.
 * - optgateway: OPTGateway (Enywork, Kinshasa): M-Pesa, Orange Money, Airtel Money, Afrimoney, cards; CDF and USD.
 *   Its API is not public, so this adapter is the place to finish once the merchant dashboard's API documentation
 *   and keys are available. Settings: OPTGATEWAY_API_URL, OPTGATEWAY_API_KEY, OPTGATEWAY_WEBHOOK_SECRET, and
 *   PAYMENTS_LIVE=1 only when Kinshasa Flow decides to take real money.
 */
import crypto from 'node:crypto';
import type { Payment } from './wallet.ts';

export interface PaymentProvider {
  id: 'test' | 'optgateway';
  live: boolean;
  /** Starts the payment. The test provider answers with an in-app checkout; OPTGateway with its hosted page. */
  start(p: Payment, returnUrl: string, callbackUrl: string): Promise<{ checkoutUrl: string | null }>;
  /** Checks a webhook's signature and reads which payment it is about and whether it succeeded. */
  webhook?(rawBody: string, headers: Record<string, string | string[] | undefined>): { id: string; paid: boolean; amount: number; currency: string } | null;
}

export const testProvider: PaymentProvider = { id: 'test', live: false, async start() { return { checkoutUrl: null }; } };

export function optgatewayProvider(env: NodeJS.ProcessEnv): PaymentProvider | null {
  const url = env.OPTGATEWAY_API_URL, key = env.OPTGATEWAY_API_KEY, secret = env.OPTGATEWAY_WEBHOOK_SECRET;
  if (!url || !key || !secret) return null;
  return {
    id: 'optgateway', live: env.PAYMENTS_LIVE === '1',
    async start(p, returnUrl, callbackUrl) {
      // TO CONFIRM against OPTGateway's API documentation: path, field names and response shape.
      const r = await fetch(`${url.replace(/\/$/, '')}/payments`, {
        method: 'POST', signal: AbortSignal.timeout(15_000),
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify({ reference: p.id, amount: p.amount, currency: p.currency, method: p.operator, phone: p.phone,
          description: `Kinshasa Flow · ${p.tokens} jetons`, return_url: returnUrl, callback_url: callbackUrl }),
      });
      if (!r.ok) throw new Error(`OPTGateway ${r.status}`);
      const j = await r.json() as { checkout_url?: string; payment_url?: string; url?: string };
      return { checkoutUrl: j.checkout_url ?? j.payment_url ?? j.url ?? null };
    },
    webhook(raw, headers) {
      // TO CONFIRM: header name and signature scheme. Assumed: HMAC-SHA256 of the raw body, hex, in x-signature.
      const sig = String(headers['x-signature'] ?? headers['x-optgateway-signature'] ?? '');
      const want = crypto.createHmac('sha256', secret).update(raw).digest('hex');
      if (!sig || sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
      const b = JSON.parse(raw) as { reference?: string; status?: string; amount?: number; currency?: string };
      if (!b.reference) return null;
      return { id: b.reference, paid: /^(paid|success|successful|completed)$/i.test(b.status ?? ''), amount: Number(b.amount), currency: String(b.currency) };
    },
  };
}
