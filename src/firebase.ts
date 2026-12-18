import { getApps, initializeApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import type { SchoolConfig, SubjectConfig } from './types/school';

const app = initializeApp(firebaseConfig);

let firestoreInstance: Firestore;
try {
  firestoreInstance = initializeFirestore(
    app,
    {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    },
    firebaseConfig.firestoreDatabaseId
  );
} catch {
  firestoreInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}

export const db = firestoreInstance;
export const auth = getAuth(app);

// Secondary Firebase App strictly for creating staff Email/Password accounts
// without signing out the currently active Admin session.
const CREATOR_APP_NAME = 'admin_account_creator';
export function getSecondaryCreatorAuth(): Auth {
  const existing = getApps().find((a) => a.name === CREATOR_APP_NAME);
  const creatorApp = existing || initializeApp(firebaseConfig, CREATOR_APP_NAME);
  return getAuth(creatorApp);
}

export const BOOTSTRAPPED_PRINCIPAL_EMAIL = 'hbontop01@gmail.com';
export const DEFAULT_CREST_PATH = '/src/assets/images/school_crest_emblem_1797571706661.jpg';

export const DEFAULT_SCHOOL_CONFIG: Omit<SchoolConfig, 'updatedAt'> = {
  schoolName: 'New Lahore Science Academy',
  subtitle: 'Secondary Project UMS School',
  address: 'Naya Pull, Chaman Park, Qartab Street near Asif Store, Lahore',
  contact: '0323-8484699, 0309-942713',
  reportTitle: 'Monthly Student Personal Report',
  examSession: 'Session 2026',
  logoDataUrl: '',
  passingPercentage: 33,
  globalResultsLocked: false,
  principalSignatureLabel: 'Principal Signature',
  teacherSignatureLabel: 'Class Teacher Signature',
};

export const DEFAULT_ACADEMY_SUBJECTS: SubjectConfig[] = [
  { id: 'islamiat', name: 'Islamiat', maxMarks: 30, passMarks: 10 },
  { id: 'urdu', name: 'Urdu', maxMarks: 50, passMarks: 17 },
  { id: 'english', name: 'English', maxMarks: 50, passMarks: 17 },
  { id: 'pak_study', name: 'Pak Study', maxMarks: 30, passMarks: 10 },
  { id: 'tarjama_quran', name: 'Tarjama Quran', maxMarks: 30, passMarks: 10 },
  { id: 'math', name: 'Math / G. Math', maxMarks: 50, passMarks: 17 },
  { id: 'che_sci', name: 'Che / Sci', maxMarks: 50, passMarks: 17 },
  { id: 'phy_edu', name: 'Phy / Edu', maxMarks: 50, passMarks: 17 },
  { id: 'bio_com_art', name: 'Bio / Com / Art', maxMarks: 50, passMarks: 17 },
];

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

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

testConnection();
