/**
 * Account deletion for members who sign in with Firebase (App Store guideline 5.1.1(v)): the app's profile of the
 * member and the sign-in account itself. Balances and photos are removed by the wallet store (WalletStore.forget).
 * On the original site's project the sign-in account is shared with the old site, so it goes there too.
 */
import { adminCredential } from './admin-cred.ts';

export interface AccountRemover {
  /** Deletes the profile and the Firebase sign-in account of `sub`. `auth` is false when the sign-in account could not be removed. */
  remove(sub: string): Promise<{ auth: boolean }>;
}

export async function firebaseAccounts(serviceAccountJson: string, prefix = '', log: (m: string) => void = () => {}): Promise<AccountRemover> {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const { getAuth } = await import('firebase-admin/auth');
  const app = getApps().find(a => a.name === 'accounts') ?? initializeApp({ credential: await adminCredential(serviceAccountJson) }, 'accounts');
  const db = getFirestore(app), auth = getAuth(app);
  return {
    async remove(sub) {
      await db.collection(`${prefix}users`).doc(sub).delete();
      try { await auth.deleteUser(sub); return { auth: true }; }
      catch (e) {
        const code = String((e as { code?: string }).code ?? '');
        if (code.includes('user-not-found')) return { auth: true };
        log(`Account deletion: sign-in account not removed by the server (${code || (e as Error).message}); the app removes it.`);
        return { auth: false };
      }
    },
  };
}
