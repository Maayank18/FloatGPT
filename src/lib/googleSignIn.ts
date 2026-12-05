import {
  auth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  browserPopupRedirectResolver,
} from './firebase';

/**
 * Google sign-in via Firebase Auth.
 * Prefers `signInWithPopup` everywhere (including localhost / 127.0.0.1) because
 * modern browsers block third-party storage iframes required by `signInWithRedirect`.
 * Falls back to `signInWithRedirect` only if the browser strictly blocks popups.
 */
export async function signInWithGoogle(): Promise<boolean> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    const result = await signInWithPopup(auth, provider, browserPopupRedirectResolver);
    return !!result?.user;
  } catch (err: any) {
    if (err?.code === 'auth/popup-blocked') {
      await signInWithRedirect(auth, provider);
      return false;
    }
    throw err;
  }
}
