import { initializeApp, getApps, getApp, deleteApp } from 'firebase/app';
import {
  initializeFirestore,
  getFirestore,
  Firestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  doc,
  getDocFromServer,
} from 'firebase/firestore';
import {
  getAuth,
  Auth,
  createUserWithEmailAndPassword,
  updateProfile,
  sendEmailVerification,
  signOut,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  NESSOUL_USERNAME_DOMAIN,
  normalizeUsername,
  isValidUsername,
  buildInternalUsernameEmail,
  isInternalUsernameEmail,
  isValidRealEmail,
  parseLoginIdentifier,
  resolveLoginIdentifierWithLookup,
} from '../utils/authIdentifier';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

let firestoreInstance: Firestore;

try {
  firestoreInstance = initializeFirestore(
    app,
    {
      // Automatically fall back to HTTP long-polling on corporate networks / firewalls / proxies
      // where WebChannel streaming connections stall silently.
      experimentalAutoDetectLongPolling: true,
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    },
    firebaseConfig.firestoreDatabaseId || undefined
  );
} catch {
  try {
    // Fallback if IndexedDB is blocked (incognito / sandboxed iframe): still keep auto-detect long-polling
    firestoreInstance = initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
      },
      firebaseConfig.firestoreDatabaseId || undefined
    );
  } catch {
    firestoreInstance = firebaseConfig.firestoreDatabaseId
      ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
      : getFirestore(app);
  }
}

export const db: Firestore = firestoreInstance;
export const auth: Auth = getAuth(app);

export {
  NESSOUL_USERNAME_DOMAIN,
  normalizeUsername,
  isValidUsername,
  buildInternalUsernameEmail,
  isInternalUsernameEmail,
  isValidRealEmail,
  parseLoginIdentifier,
  resolveLoginIdentifierWithLookup,
};

/**
 * Provisions a new Email/Password user in Firebase Authentication using an isolated
 * secondary Firebase App instance so the currently signed-in Administrator is NEVER
 * signed out. Passwords are sent directly to Firebase Auth and NEVER stored in Firestore.
 */
export async function provisionEmailPasswordAccount(params: {
  email: string;
  password: string;
  displayName: string;
  sendVerification?: boolean;
}): Promise<{ uid: string; email: string }> {
  const cleanEmail = params.email.trim().toLowerCase();
  if (!isValidRealEmail(cleanEmail)) {
    throw new Error('Debes ingresar un correo electrónico real y válido.');
  }
  const secondaryAppName = `nessoul-provision-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryAppName);
  const secondaryAuth = getAuth(secondaryApp);

  try {
    const credential = await createUserWithEmailAndPassword(
      secondaryAuth,
      cleanEmail,
      params.password
    );
    if (params.displayName.trim()) {
      await updateProfile(credential.user, { displayName: params.displayName.trim() }).catch(
        () => {}
      );
    }
    if (params.sendVerification !== false) {
      await sendEmailVerification(credential.user).catch(() => {});
    }
    const uid = credential.user.uid;
    await signOut(secondaryAuth).catch(() => {});
    return { uid, email: cleanEmail };
  } finally {
    await deleteApp(secondaryApp).catch(() => {});
  }
}

export async function testFirestoreConnection(): Promise<{
  ok: boolean;
  errorCode?: string;
  errorMessage?: string;
}> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true };
  } catch (error: any) {
    const code = error?.code || '';
    const message = error instanceof Error ? error.message : String(error);
    // Permission denied on test/connection still means the server responded; offline/unavailable/quota means sync issue
    if (code === 'permission-denied') {
      return { ok: true };
    }
    if (message.includes('the client is offline')) {
      console.error('Firestore server connection check failed: client is offline.');
    }
    return { ok: false, errorCode: code, errorMessage: message };
  }
}

export default app;
