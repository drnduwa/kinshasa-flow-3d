/**
 * Who is calling: a member of this server (local sign-in token) or a Firebase user (ID token, checked against
 * Google's public keys for the project, so no service account is needed for this).
 */
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { Community } from './community.ts';

export interface Caller { uid: string; name: string; kind: 'local' | 'firebase' }

export function identity(community: Community, firebaseProjectId?: string | null) {
  const jwks = firebaseProjectId
    ? createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'))
    : null;
  return async function who(authorization: string | undefined): Promise<Caller | null> {
    const token = (authorization ?? '').startsWith('Bearer ') ? authorization!.slice(7) : '';
    if (!token) return null;
    const local = community.me(token);
    if (local) return { uid: `local:${local.id}`, name: local.name, kind: 'local' };
    if (!jwks || token.split('.').length !== 3) return null;
    try {
      const { payload } = await jwtVerify(token, jwks, { issuer: `https://securetoken.google.com/${firebaseProjectId}`, audience: firebaseProjectId! });
      if (!payload.sub) return null;
      return { uid: `fb:${payload.sub}`, name: String(payload.name ?? payload.email ?? 'Membre'), kind: 'firebase' };
    } catch { return null; }
  };
}
