import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  GoogleAuthProvider,
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  auth,
  createWorkspaceGoogleProvider,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  WORKSPACE_SCOPES,
  workspaceAuth,
  workspaceOAuthClientId,
} from '../lib/firebase';
import { FIELD_LIMITS, UserProfile } from '../types/property';

const BOOTSTRAPPED_ADMIN_EMAIL = 'mallesh.reddy123@gmail.com';

interface GoogleTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string; hint?: string }) => void;
}

interface GoogleAccountsOAuth2 {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    hint?: string;
    prompt?: string;
    callback: (response: GoogleTokenResponse) => void;
    error_callback?: (error: { type?: string; message?: string }) => void;
  }) => GoogleTokenClient;
}

function getGoogleOAuth2(): GoogleAccountsOAuth2 | null {
  const win = window as unknown as {
    google?: { accounts?: { oauth2?: GoogleAccountsOAuth2 } };
  };
  return win.google?.accounts?.oauth2 || null;
}

export function formatFirebaseAuthError(err: unknown, fallback: string): string {
  const code = (err as { code?: string })?.code || '';
  const rawMessage = err instanceof Error ? err.message : String(err || '');

  if (
    code === 'auth/internal-error' ||
    code === 'auth/web-storage-unsupported' ||
    code === 'auth/missing-iframe-start' ||
    rawMessage.includes('auth/internal-error') ||
    rawMessage.includes('auth/web-storage-unsupported')
  ) {
    return 'Browser blocked cross-origin sign-in popup storage (auth/internal-error). Try "Retry Direct Google Auth" or open the app in a new tab.';
  }
  if (code === 'auth/popup-blocked' || rawMessage.includes('auth/popup-blocked')) {
    return 'Sign-in popup was blocked by your browser. Please allow popups for this site and try again.';
  }
  if (
    code === 'auth/popup-closed-by-user' ||
    rawMessage.includes('auth/popup-closed-by-user')
  ) {
    return 'Google authorization popup was closed before completing sign-in.';
  }
  if (
    code === 'auth/unauthorized-domain' ||
    rawMessage.includes('auth/unauthorized-domain')
  ) {
    return 'This preview domain is not authorized yet for Firebase Auth. Open the app from its authorized URL or check Firebase Auth domains.';
  }
  return rawMessage || fallback;
}

async function verifyWorkspaceDriveScope(token: string): Promise<void> {
  try {
    const res = await fetch(
      `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(token)}`
    );
    if (!res.ok) return;
    const info = (await res.json()) as { scope?: string };
    if (typeof info.scope === 'string') {
      const scopes = info.scope.split(/\s+/);
      if (!scopes.includes('https://www.googleapis.com/auth/drive.readonly')) {
        throw new Error(
          'Google Drive permission was not granted (insufficient authentication scopes). Please approve Google Drive access on the consent screen and try again.'
        );
      }
    }
  } catch (err) {
    if (
      err instanceof Error &&
      err.message.includes('insufficient authentication scopes')
    ) {
      throw err;
    }
  }
}

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  authReady: boolean;
  authError: string | null;
  workspaceAccessToken: string | null;
  signInWithGoogle: () => Promise<void>;
  connectGoogleWorkspace: () => Promise<string | null>;
  connectGoogleWorkspaceDirect: () => Promise<string | null>;
  clearWorkspaceToken: () => void;
  logout: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  // In-memory-only OAuth access token for Google Sheets & Drive (never persisted to storage)
  const [workspaceAccessToken, setWorkspaceAccessToken] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);

      if (!firebaseUser) {
        setProfile(null);
        setIsAdmin(false);
        setWorkspaceAccessToken(null);
        setAuthReady(true);
        return;
      }

      try {
        const email = (firebaseUser.email || '').slice(0, FIELD_LIMITS.EMAIL_MAX);
        const isBootstrapped =
          firebaseUser.emailVerified && email === BOOTSTRAPPED_ADMIN_EMAIL;

        let adminDocExists = false;
        if (!isBootstrapped && firebaseUser.emailVerified) {
          try {
            const adminSnap = await getDoc(doc(db, 'admins', firebaseUser.uid));
            adminDocExists = adminSnap.exists();
          } catch {
            adminDocExists = false;
          }
        }

        const resolvedAdmin = isBootstrapped || adminDocExists;
        setIsAdmin(resolvedAdmin);

        const userPath = `users/${firebaseUser.uid}`;
        const userRef = doc(db, 'users', firebaseUser.uid);
        const displayName = (firebaseUser.displayName || email.split('@')[0] || 'Member').slice(
          0,
          FIELD_LIMITS.USER_NAME_MAX
        );
        const photoURL = (firebaseUser.photoURL || '').slice(0, 600);
        const fallbackProfile: UserProfile = {
          uid: firebaseUser.uid,
          displayName,
          email,
          photoURL: photoURL || undefined,
          role: resolvedAdmin ? 'admin' : 'user',
        };

        const isQuotaOrOfflineError = (err: unknown): boolean => {
          const code = (err as { code?: string })?.code;
          const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
          return (
            code === 'unavailable' ||
            msg.includes('client is offline') ||
            msg.includes('could not reach cloud firestore') ||
            msg.includes('quota') ||
            msg.includes('resource_exhausted') ||
            msg.includes('exhausted') ||
            msg.includes('free daily read units') ||
            msg.includes('quota limit exceeded')
          );
        };

        let existingSnap = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            existingSnap = await getDoc(userRef);
            break;
          } catch (err) {
            if (isQuotaOrOfflineError(err)) {
              if (attempt === 0 && !String(err).toLowerCase().includes('quota')) {
                await new Promise((resolve) => setTimeout(resolve, 1200));
                continue;
              }
              existingSnap = null;
              break;
            }
            handleFirestoreError(err, OperationType.GET, userPath);
          }
        }

        if (!existingSnap) {
          setProfile(fallbackProfile);
        } else if (!existingSnap.exists()) {
          const newProfile: Record<string, unknown> = {
            uid: firebaseUser.uid,
            displayName,
            email,
            role: resolvedAdmin ? 'admin' : 'user',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (photoURL) {
            newProfile.photoURL = photoURL;
          }
          if (firebaseUser.emailVerified) {
            try {
              await setDoc(userRef, newProfile);
            } catch (err) {
              if (!isQuotaOrOfflineError(err)) {
                handleFirestoreError(err, OperationType.WRITE, userPath);
              }
            }
          }
          setProfile(fallbackProfile);
        } else {
          const existingData = existingSnap.data() as UserProfile;
          setProfile({
            ...existingData,
            role: resolvedAdmin ? 'admin' : existingData.role,
          });
        }
      } catch (err) {
        console.error('Failed to resolve user profile:', err);
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsubscribe();
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(formatFirebaseAuthError(err, 'Unable to sign in with Google.'));
    }
  }, []);

  const connectGoogleWorkspaceDirect = useCallback(async (): Promise<string | null> => {
    const oauth2 = getGoogleOAuth2();
    if (!oauth2 || !workspaceOAuthClientId) {
      throw new Error(
        'Direct Google Auth client is unavailable in this window. Please open the app in a new tab and try again.'
      );
    }

    return new Promise<string | null>((resolve, reject) => {
      try {
        const client = oauth2.initTokenClient({
          client_id: workspaceOAuthClientId,
          scope: WORKSPACE_SCOPES.join(' '),
          hint: user?.email || undefined,
          prompt: 'consent select_account',
          callback: (response) => {
            if (response.error) {
              reject(
                new Error(
                  response.error_description ||
                    `Google authorization failed (${response.error}).`
                )
              );
              return;
            }
            const token = response.access_token;
            if (!token) {
              reject(new Error('Could not obtain Google Drive & Sheets access token.'));
              return;
            }
            void verifyWorkspaceDriveScope(token)
              .then(() => {
                setWorkspaceAccessToken(token);
                resolve(token);
              })
              .catch((scopeErr) => {
                setWorkspaceAccessToken(null);
                reject(scopeErr);
              });
          },
          error_callback: (err) => {
            reject(
              new Error(
                err.message ||
                  'Google authorization popup could not be completed. Try opening the app in a new tab.'
              )
            );
          },
        });
        client.requestAccessToken({
          prompt: 'consent select_account',
          hint: user?.email || undefined,
        });
      } catch (err) {
        reject(
          new Error(
            err instanceof Error
              ? err.message
              : 'Unable to launch direct Google authorization.'
          )
        );
      }
    });
  }, [user?.email]);

  const connectGoogleWorkspace = useCallback(async (): Promise<string | null> => {
    setAuthError(null);
    try {
      const provider = createWorkspaceGoogleProvider(user?.email);
      const result = await signInWithPopup(workspaceAuth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const token = credential?.accessToken || null;
      if (!token) {
        throw new Error('Could not obtain Google Sheets & Drive access token.');
      }
      await verifyWorkspaceDriveScope(token);
      setWorkspaceAccessToken(token);
      return token;
    } catch (err) {
      const msg = formatFirebaseAuthError(
        err,
        'Unable to connect Google Sheets & Drive.'
      );
      throw new Error(msg);
    }
  }, [user?.email]);

  const clearWorkspaceToken = useCallback(() => {
    setWorkspaceAccessToken(null);
  }, []);

  const logout = useCallback(async () => {
    setAuthError(null);
    setWorkspaceAccessToken(null);
    await Promise.allSettled([signOut(auth), signOut(workspaceAuth)]);
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        isAdmin,
        authReady,
        authError,
        workspaceAccessToken,
        signInWithGoogle,
        connectGoogleWorkspace,
        connectGoogleWorkspaceDirect,
        clearWorkspaceToken,
        logout,
        clearAuthError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
