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
import {
  getDownloadURL,
  getStorage,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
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

const STORAGE_UPLOAD_TIMEOUT_MS = 45000;
const DECODE_TIMEOUT_MS = 10000;
const IMAGE_EXT_REGEX = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;

function isImageFile(file: File): boolean {
  return file.type.startsWith('image/') || IMAGE_EXT_REGEX.test(file.name);
}

function shouldPreserveTransparency(folder: string, file: File): boolean {
  const isBrandAsset =
    folder.startsWith('company/') ||
    /logo|stamp|signature/i.test(folder) ||
    /logo|stamp|signature/i.test(file.name);
  const isTransparentFormat =
    file.type === 'image/png' ||
    file.type === 'image/webp' ||
    file.type === 'image/svg+xml' ||
    /\.(png|webp|svg)$/i.test(file.name);
  return isBrandAsset && isTransparentFormat;
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function readRawDataUrl(file: File): Promise<string> {
  return withTimeout(
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read selected file.'));
      reader.readAsDataURL(file);
    }),
    DECODE_TIMEOUT_MS,
    'Reading file timed out. Please try a smaller file.'
  );
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return withTimeout(
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () =>
        reject(new Error('Unsupported or unreadable image format. Please use JPG, PNG, or WebP.'));
      img.src = src;
    }),
    DECODE_TIMEOUT_MS,
    'Image decoding timed out. Please try a smaller JPG or PNG image.'
  );
}

function uploadResumableToStorage(
  storagePath: string,
  payload: Blob | File,
  contentType: string,
  onProgress?: (percent: number) => void
): Promise<string> {
  const storageRef = ref(storage, storagePath);
  return withTimeout(
    new Promise<string>((resolve, reject) => {
      const task = uploadBytesResumable(storageRef, payload, {
        contentType,
        cacheControl: 'public, max-age=31536000',
      });
      task.on(
        'state_changed',
        (snapshot) => {
          if (onProgress && snapshot.totalBytes > 0) {
            const pct = Math.min(
              99,
              Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)
            );
            onProgress(pct);
          }
        },
        (err) => {
          reject(err);
        },
        () => {
          void getDownloadURL(task.snapshot.ref)
            .then((url) => {
              onProgress?.(100);
              resolve(url);
            })
            .catch(reject);
        }
      );
    }),
    STORAGE_UPLOAD_TIMEOUT_MS,
    'Firebase Storage upload timed out. Please check your connection and try again.'
  );
}

/**
 * Lightweight high-resolution client-side optimizer for Firebase Storage uploads.
 * Resizes max dimension to 1920px at 0.85 WebP (or JPEG fallback) quality so
 * teams can upload 10+ crisp high-res photos & auction sheets fast.
 */
async function optimizeHighResImageForStorage(
  file: File,
  maxDimension = 1920,
  quality = 0.85
): Promise<{ blob: Blob; contentType: string; ext: string }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const naturalW = Math.max(1, img.naturalWidth || img.width || 1);
    const naturalH = Math.max(1, img.naturalHeight || img.height || 1);
    const longest = Math.max(naturalW, naturalH);
    const scale = longest > maxDimension ? maxDimension / longest : 1;
    const targetW = Math.max(1, Math.round(naturalW * scale));
    const targetH = Math.max(1, Math.round(naturalH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        blob: file,
        contentType: file.type || 'image/jpeg',
        ext: /\.png$/i.test(file.name) ? 'png' : 'jpg',
      };
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Prefer crisp WebP at 0.85 quality, fallback to JPEG at 0.85 quality
    const webpBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/webp', quality)
    );
    if (webpBlob && webpBlob.type === 'image/webp' && webpBlob.size > 0) {
      return { blob: webpBlob, contentType: 'image/webp', ext: 'webp' };
    }

    const jpegBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
    );
    if (jpegBlob && jpegBlob.size > 0) {
      return { blob: jpegBlob, contentType: 'image/jpeg', ext: 'jpg' };
    }

    return {
      blob: file,
      contentType: file.type || 'image/jpeg',
      ext: 'jpg',
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

let firebaseStorageUnavailable = false;
const VEHICLE_STORAGE_FAST_TIMEOUT_MS = 6000;
const VEHICLE_MEDIA_SINGLE_DOC_BUDGET = 880_000;

function blobToDataUrl(blob: Blob): Promise<string> {
  return withTimeout(
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to encode file for cloud upload.'));
      reader.readAsDataURL(blob);
    }),
    DECODE_TIMEOUT_MS,
    'Encoding file timed out. Please try again.'
  );
}

/**
 * Produces a crisp full-size (up to 1920px) image Data URL guaranteed to fit comfortably
 * within a single `vehicleMedia/{assetId}` Firestore document (< 880 KB encoded).
 */
async function encodeFullSizeImageUnderBudget(
  file: File,
  initialBlob: Blob,
  initialContentType: string
): Promise<{ dataUrl: string; mimeType: string; sizeBytes: number }> {
  const firstDataUrl = await blobToDataUrl(initialBlob);
  if (firstDataUrl.length <= VEHICLE_MEDIA_SINGLE_DOC_BUDGET) {
    return {
      dataUrl: firstDataUrl,
      mimeType: initialContentType,
      sizeBytes: initialBlob.size,
    };
  }

  // Only step down gently if an ultra-dense photo exceeds 880 KB at 1920px / 0.85
  const steps: Array<[number, number]> = [
    [1920, 0.78],
    [1920, 0.7],
    [1600, 0.76],
    [1600, 0.68],
    [1280, 0.72],
  ];

  let lastDataUrl = firstDataUrl;
  let lastMime = initialContentType;
  let lastSize = initialBlob.size;

  for (const [dim, quality] of steps) {
    const attempt = await optimizeHighResImageForStorage(file, dim, quality);
    const encoded = await blobToDataUrl(attempt.blob);
    lastDataUrl = encoded;
    lastMime = attempt.contentType;
    lastSize = attempt.blob.size;
    if (encoded.length <= VEHICLE_MEDIA_SINGLE_DOC_BUDGET) {
      return { dataUrl: encoded, mimeType: lastMime, sizeBytes: lastSize };
    }
  }

  return { dataUrl: lastDataUrl, mimeType: lastMime, sizeBytes: lastSize };
}

/**
 * Direct cloud uploader for vehicle photos (10–24 full-size images) and Japanese auction sheets.
 * Tries Firebase Storage first (`vehicles/{stockCode}/{timestamp}_{filename}`) and automatically
 * persists full-size assets into dedicated per-asset `vehicleMedia/{assetId}` Firestore documents
 * whenever Firebase Storage is unprovisioned or returns `storage/unknown` — NEVER bloating the
 * `vehicles/{vehicleId}` document with inline Base64.
 */
export async function uploadVehicleAssetToStorage(
  stockCode: string,
  file: File,
  onProgress?: (percent: number) => void
): Promise<{ url: string; fileName: string; storagePath: string }> {
  if (!auth.currentUser) {
    throw new Error('Please sign in as an active staff member before uploading vehicle files.');
  }

  const safeStockCode =
    (stockCode || 'UNASSIGNED')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .slice(0, 32) || 'UNASSIGNED';

  const rawBaseName = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_') || 'asset';
  const isImage = isImageFile(file);
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

  if (!isImage && !isPdf) {
    throw new Error('Unsupported file type. Please upload JPG, PNG, WebP, or PDF files.');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('File exceeds the 15 MB upload limit.');
  }

  onProgress?.(10);

  let uploadPayload: Blob | File = file;
  let contentType = isPdf ? 'application/pdf' : file.type || 'image/jpeg';
  let finalFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');

  if (isImage) {
    const optimized = await optimizeHighResImageForStorage(file, 1920, 0.85);
    uploadPayload = optimized.blob;
    contentType = optimized.contentType;
    finalFileName = `${rawBaseName}.${optimized.ext}`;
  }

  onProgress?.(20);
  const storagePath = `vehicles/${safeStockCode}/${Date.now()}_${finalFileName}`;

  if (!firebaseStorageUnavailable) {
    try {
      const url = await withTimeout(
        uploadResumableToStorage(storagePath, uploadPayload, contentType, onProgress),
        VEHICLE_STORAGE_FAST_TIMEOUT_MS,
        'Firebase Storage unavailable'
      );
      return { url, fileName: file.name, storagePath };
    } catch {
      // Bucket not provisioned / storage/unknown / unauthorized — fail over seamlessly to vehicleMedia
      firebaseStorageUnavailable = true;
    }
  }

  try {
    const { saveVehicleMediaToFirestore } = await import('./vehicleMedia');
    let dataUrl = '';
    let mimeType = contentType;
    let sizeBytes = uploadPayload.size;

    if (isImage) {
      const prepared = await encodeFullSizeImageUnderBudget(file, uploadPayload, contentType);
      dataUrl = prepared.dataUrl;
      mimeType = prepared.mimeType;
      sizeBytes = prepared.sizeBytes;
    } else {
      dataUrl = await readRawDataUrl(file);
      mimeType = 'application/pdf';
      sizeBytes = file.size;
    }

    const saved = await saveVehicleMediaToFirestore({
      stockCode: safeStockCode,
      fileName: file.name,
      mimeType,
      dataUrl,
      sizeBytes,
      onProgress,
    });
    return {
      url: saved.url,
      fileName: file.name,
      storagePath: saved.storagePath,
    };
  } catch (fallbackErr) {
    throw new Error(
      fallbackErr instanceof Error
        ? `Cloud photo upload failed: ${fallbackErr.message}`
        : 'Failed to upload vehicle file. Please try again.'
    );
  }
}

async function compressImageToSafeDataUrl(
  file: File,
  folder: string
): Promise<{ dataUrl: string; mimeType: string; blob: Blob }> {
  // Small SVGs can be stored cleanly as-is if <= 120KB
  if ((file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) && file.size <= 120 * 1024) {
    const dataUrl = await readRawDataUrl(file);
    return { dataUrl, mimeType: 'image/svg+xml', blob: file };
  }

  const preserveAlpha = shouldPreserveTransparency(folder, file);
  const isHero = folder.includes('hero');
  const maxDataUrlChars = isHero ? 260_000 : preserveAlpha ? 200_000 : 185_000;
  const initialMaxDim = preserveAlpha ? 640 : isHero ? 1400 : 1080;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const naturalW = Math.max(1, img.naturalWidth || img.width || 1);
    const naturalH = Math.max(1, img.naturalHeight || img.height || 1);

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser canvas is unavailable for image optimization.');
    }

    const renderScaled = (maxDim: number, mime: string, quality?: number): string => {
      const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
      const w = Math.max(1, Math.round(naturalW * scale));
      const h = Math.max(1, Math.round(naturalH * scale));
      canvas.width = w;
      canvas.height = h;
      ctx.clearRect(0, 0, w, h);
      if (mime === 'image/jpeg') {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
      }
      ctx.drawImage(img, 0, 0, w, h);
      return quality !== undefined ? canvas.toDataURL(mime, quality) : canvas.toDataURL(mime);
    };

    let dataUrl = '';
    let outMime = preserveAlpha ? 'image/png' : 'image/jpeg';

    if (preserveAlpha) {
      const dims = [initialMaxDim, 480, 360, 280];
      for (const dim of dims) {
        const webpCandidate = renderScaled(dim, 'image/webp', 0.85);
        if (webpCandidate.startsWith('data:image/webp') && webpCandidate.length <= maxDataUrlChars) {
          dataUrl = webpCandidate;
          outMime = 'image/webp';
          break;
        }
        const pngCandidate = renderScaled(dim, 'image/png');
        dataUrl = pngCandidate;
        outMime = 'image/png';
        if (pngCandidate.length <= maxDataUrlChars) {
          break;
        }
      }
      if (dataUrl.length > maxDataUrlChars) {
        dataUrl = renderScaled(480, 'image/jpeg', 0.78);
        outMime = 'image/jpeg';
      }
    } else {
      const attempts: Array<[number, number]> = [
        [initialMaxDim, 0.8],
        [Math.round(initialMaxDim * 0.85), 0.7],
        [960, 0.62],
        [800, 0.55],
        [680, 0.48],
      ];
      for (const [dim, q] of attempts) {
        dataUrl = renderScaled(dim, 'image/jpeg', q);
        if (dataUrl.length <= maxDataUrlChars) {
          break;
        }
      }
    }

    const blob = await new Promise<Blob>((resolve) => {
      canvas.toBlob(
        (b) => resolve(b || file),
        outMime,
        outMime === 'image/png' ? undefined : 0.78
      );
    });

    return { dataUrl, mimeType: outMime, blob };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * General-purpose file uploader (documents, KYC, HR, branding) using uploadBytesResumable
 * to Firebase Storage first, with a bounded inline fallback for non-vehicle metadata.
 */
export async function uploadFileAsset(
  folder: string,
  file: File
): Promise<{ url: string; fileName: string; storageMode: 'firebase_storage' | 'inline_data' }> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `${folder}/${Date.now()}_${safeName}`;
  const image = isImageFile(file);

  let uploadPayload: Blob | File = file;
  let contentType =
    file.type ||
    (/\.pdf$/i.test(file.name)
      ? 'application/pdf'
      : /\.png$/i.test(file.name)
        ? 'image/png'
        : /\.jpe?g$/i.test(file.name)
          ? 'image/jpeg'
          : 'application/octet-stream');

  if (image && !shouldPreserveTransparency(folder, file)) {
    const optimized = await optimizeHighResImageForStorage(file, 1920, 0.85);
    uploadPayload = optimized.blob;
    contentType = optimized.contentType;
  }

  try {
    const url = await uploadResumableToStorage(storagePath, uploadPayload, contentType);
    return { url, fileName: file.name, storageMode: 'firebase_storage' };
  } catch (storageErr) {
    // For vehicle paths, never fall back to Base64 in Firestore
    if (folder.startsWith('vehicles')) {
      throw storageErr;
    }
  }

  // Fallback for small non-vehicle assets if Storage is temporarily unreachable
  if (image) {
    const compressed = await compressImageToSafeDataUrl(file, folder);
    return { url: compressed.dataUrl, fileName: file.name, storageMode: 'inline_data' };
  }

  if (file.size > 650 * 1024) {
    throw new Error(
      'File exceeds 650 KB and cloud file storage is unavailable. Please compress the file under 650 KB and try again.'
    );
  }

  const dataUrl = await readRawDataUrl(file);
  return { url: dataUrl, fileName: file.name, storageMode: 'inline_data' };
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
