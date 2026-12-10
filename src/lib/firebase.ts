import { initializeApp } from 'firebase/app';
import {
  browserPopupRedirectResolver,
  getAuth,
  GoogleAuthProvider,
  initializeAuth,
  inMemoryPersistence,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

interface AppletFirebaseConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId?: string;
  storageBucket: string;
  messagingSenderId: string;
  measurementId?: string;
  oAuthClientId?: string;
  recaptchaSiteKey?: string;
}

const activeConfig = firebaseConfig as AppletFirebaseConfig;

// Preserve the provisioned Firestore project & named database even when OAuth setup
// rewrites firebase-applet-config.json to target the user's Workspace Cloud project.
const FIRESTORE_FALLBACK_CONFIG: AppletFirebaseConfig = {
  projectId: 'gen-lang-client-0236489294',
  appId: '1:75587824234:web:e274e2bb01ef21934e7813',
  apiKey: 'AIzaSyAYPps8teZJcfN9xqGz_-K5T1exHKyX1mc',
  authDomain: 'gen-lang-client-0236489294.firebaseapp.com',
  firestoreDatabaseId: 'ai-studio-8b43bad9-c928-4f4b-bb9e-07c1215521d8',
  storageBucket: 'gen-lang-client-0236489294.firebasestorage.app',
  messagingSenderId: '75587824234',
  measurementId: '',
  oAuthClientId: '75587824234-5i7g37ot37u2m68udnbfi69141n9tnaj.apps.googleusercontent.com',
  recaptchaSiteKey: '',
};

const primaryConfig: AppletFirebaseConfig = activeConfig.firestoreDatabaseId
  ? activeConfig
  : FIRESTORE_FALLBACK_CONFIG;

const primaryDatabaseId =
  primaryConfig.firestoreDatabaseId || 'ai-studio-8b43bad9-c928-4f4b-bb9e-07c1215521d8';

export const PRIMARY_FIREBASE_PROJECT_ID = primaryConfig.projectId;
export const PRIMARY_FIRESTORE_DATABASE_ID = primaryDatabaseId;
export const FIREBASE_UPGRADE_URL = `https://console.firebase.google.com/project/${primaryConfig.projectId}/firestore/databases/${primaryDatabaseId}/data?openUpgradeDialog=true`;

const app = initializeApp(primaryConfig);

function createFirestoreDb() {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      primaryDatabaseId
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        {
          experimentalForceLongPolling: true,
        },
        primaryDatabaseId
      );
    } catch {
      return getFirestore(app, primaryDatabaseId);
    }
  }
}

export const db = createFirestoreDb();
export const storage = getStorage(app);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets.readonly',
  'https://www.googleapis.com/auth/drive.readonly',
] as const;

export const workspaceOAuthClientId = activeConfig.oAuthClientId || '';

// Dedicated secondary app for Google Drive / Sheets OAuth so:
// 1. It uses the newly provisioned OAuth project in firebase-applet-config.json.
// 2. It uses inMemoryPersistence to avoid browser IndexedDB/storage internal-errors.
// 3. It never clobbers the primary Firestore user session in `auth`.
const workspaceOAuthApp = initializeApp(activeConfig, 'workspace-oauth');

function createWorkspaceAuth() {
  try {
    return initializeAuth(workspaceOAuthApp, {
      popupRedirectResolver: browserPopupRedirectResolver,
      persistence: inMemoryPersistence,
    });
  } catch {
    return getAuth(workspaceOAuthApp);
  }
}

export const workspaceAuth = createWorkspaceAuth();

export function createWorkspaceGoogleProvider(loginHint?: string | null): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  WORKSPACE_SCOPES.forEach((scope) => provider.addScope(scope));
  const params: Record<string, string> = {
    prompt: 'select_account consent',
  };
  if (loginHint) {
    params.login_hint = loginHint;
  }
  provider.setCustomParameters(params);
  return provider;
}

export const workspaceGoogleProvider = createWorkspaceGoogleProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection() {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      return;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('the client is offline')) {
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          continue;
        }
        console.warn('Firestore connection check detected offline state.');
      }
      return;
    }
  }
}
