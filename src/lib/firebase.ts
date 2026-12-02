import { deleteApp, getApps, initializeApp } from 'firebase/app';
import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendPasswordResetEmail,
  signOut,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { getDownloadURL, getStorage, ref, uploadBytes } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

export const ADMIN_BOOTSTRAP_EMAIL = 'techhub.wali@gmail.com';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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

/**
 * Provision a new staff login from HR without signing out the active HR/Admin session.
 * Uses an isolated secondary Firebase App instance, creates the Auth account with a
 * secure random temporary password, triggers Firebase's password-set email, and signs out
 * the secondary app immediately.
 */
export async function provisionEmployeeAuthAccount(email: string): Promise<{
  uid: string;
  resetEmailSent: boolean;
}> {
  const normalizedEmail = email.trim().toLowerCase();
  const secondaryName = 'auzio-hr-provisioning';
  const existing = getApps().find((a) => a.name === secondaryName);
  const secondaryApp = existing || initializeApp(firebaseConfig, secondaryName);
  const secondaryAuth = getAuth(secondaryApp);

  // Cryptographically strong random initial password — employee sets their own via reset link
  const randomBytes = new Uint8Array(18);
  crypto.getRandomValues(randomBytes);
  const tempPassword =
    'Auz!' +
    Array.from(randomBytes, (b) => b.toString(16).padStart(2, '0')).join('') +
    '9a';

  try {
    const cred = await createUserWithEmailAndPassword(
      secondaryAuth,
      normalizedEmail,
      tempPassword
    );
    const uid = cred.user.uid;
    let resetEmailSent = false;
    try {
      await sendPasswordResetEmail(secondaryAuth, normalizedEmail);
      resetEmailSent = true;
    } catch (resetErr) {
      console.warn('Password reset email dispatch warning:', resetErr);
    }
    await signOut(secondaryAuth);
    return { uid, resetEmailSent };
  } finally {
    try {
      await signOut(secondaryAuth);
      await deleteApp(secondaryApp);
    } catch {
      // ignore cleanup errors
    }
  }
}

/**
 * Re-authenticate the current Owner before sensitive operations (e.g. Banking Details update).
 */
export async function reauthenticateCurrentUser(password?: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('You must be signed in to verify your identity.');
  }
  const hasPasswordProvider = user.providerData.some(
    (p) => p.providerId === 'password'
  );
  if (hasPasswordProvider) {
    if (!password || !password.trim()) {
      throw new Error('Please enter your account password to confirm this change.');
    }
    if (!user.email) {
      throw new Error('Account email is missing.');
    }
    const cred = EmailAuthProvider.credential(user.email, password);
    await reauthenticateWithCredential(user, cred);
    return;
  }
  await reauthenticateWithPopup(user, googleProvider);
}

/**
 * Upload a file (image or PDF/document) to Firebase Storage, with automatic
 * client-side compressed fallback if Storage bucket is not yet enabled.
 */
export async function uploadFileAsset(
  folder: string,
  file: File
): Promise<{ url: string; fileName: string; storageMode: 'firebase_storage' | 'inline_data' }> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `${folder}/${Date.now()}_${safeName}`;

  try {
    const storageRef = ref(storage, storagePath);
    const uploadPromise = uploadBytes(storageRef, file, {
      contentType: file.type || 'application/octet-stream',
    });
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Storage upload timeout')), 8000)
    );
    const snapshot = await Promise.race([uploadPromise, timeoutPromise]);
    const url = await getDownloadURL(snapshot.ref);
    return { url, fileName: file.name, storageMode: 'firebase_storage' };
  } catch {
    // Graceful fallback when Firebase Storage bucket isn't enabled yet
    const dataUrl = await readFileAsDataUrl(file);
    return { url: dataUrl, fileName: file.name, storageMode: 'inline_data' };
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    // If image > 350KB, resize/compress slightly so Firestore docs stay well under 1MB limit
    if (file.type.startsWith('image/') && file.size > 350 * 1024) {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxDim = 1280;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            const ratio = Math.min(maxDim / width, maxDim / height);
            width = Math.round(width * ratio);
            height = Math.round(height * ratio);
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            resolve(canvas.toDataURL('image/jpeg', 0.8));
            return;
          }
          resolve(String(reader.result || ''));
        };
        img.onerror = () => resolve(String(reader.result || ''));
        img.src = String(reader.result || '');
      };
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsDataURL(file);
      return;
    }

    if (file.size > 750 * 1024) {
      reject(
        new Error(
          'File is larger than 750KB and Firebase Storage is not active. Please compress the file or activate Firebase Storage.'
        )
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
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

void testConnection();
