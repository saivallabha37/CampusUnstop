import { GoogleAuthProvider, signInWithPopup, signInWithRedirect } from 'firebase/auth';
import { auth } from '../firebase';

/**
 * Initiates Google Sign-In using popup-first strategy for cross-origin reliability:
 * - On apps hosted on a different domain from Firebase's authDomain (e.g. Vercel + firebaseapp.com),
 *   cross-origin signInWithRedirect is blocked by third-party storage partitioning on modern
 *   Chrome, Safari, and Firefox browsers.
 * - signInWithPopup avoids cross-origin redirect storage partitioning when called directly from a
 *   user click gesture, on both desktop and mobile browsers.
 * - Falls back to signInWithRedirect only if popups are blocked or unsupported.
 */
export const signInWithGoogle = async () => {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    return await signInWithPopup(auth, provider);
  } catch (error) {
    if (
      error.code === 'auth/popup-blocked' ||
      error.code === 'auth/operation-not-supported-in-this-environment'
    ) {
      console.warn('Popup blocked or unsupported, falling back to redirect:', error.code);
      await signInWithRedirect(auth, provider);
      return;
    }
    throw error;
  }
};
