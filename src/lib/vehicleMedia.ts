import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { useEffect, useState } from 'react';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

export const FIRESTORE_MEDIA_PREFIX = 'fs-media://';
const SINGLE_DOC_MAX_CHARS = 880_000;
const CHUNK_SIZE_CHARS = 750_000;
const IDB_NAME = 'auzio_vehicle_media_v1';
const IDB_STORE = 'media';

interface StoredMediaDoc {
  stockCode?: string;
  fileName?: string;
  mimeType?: string;
  chunkCount?: number;
  dataUrl?: string;
}

interface StoredChunkDoc {
  index?: number;
  chunk?: string;
}

const memoryDisplayCache = new Map<string, string>();
const inFlightResolutions = new Map<string, Promise<string>>();

export function isFirestoreMediaUrl(url?: string | null): boolean {
  return Boolean(url && url.startsWith(FIRESTORE_MEDIA_PREFIX));
}

export function extractFirestoreMediaId(url: string): string {
  return url.slice(FIRESTORE_MEDIA_PREFIX.length).trim();
}

function generateMediaAssetId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `vm_${Date.now().toString(36)}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function openMediaDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(IDB_STORE)) {
          database.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readFromIdb(assetId: string): Promise<string | null> {
  const database = await openMediaDb();
  if (!database) return null;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(assetId);
      req.onsuccess = () => {
        resolve(typeof req.result === 'string' ? req.result : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeToIdb(assetId: string, dataUrl: string): Promise<void> {
  const database = await openMediaDb();
  if (!database) return;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(dataUrl, assetId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function dataUrlToDisplayUrl(dataUrl: string, mimeType?: string): string {
  const isPdf =
    mimeType === 'application/pdf' || dataUrl.startsWith('data:application/pdf');
  if (!isPdf) return dataUrl;

  // Convert PDF data URLs to Blob URLs so <iframe> renders multi-MB PDFs cleanly across browsers
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return dataUrl;
    const base64 = dataUrl.slice(commaIdx + 1);
    const binaryStr = atob(base64);
    const len = binaryStr.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: 'application/pdf' });
    return URL.createObjectURL(blob);
  } catch {
    return dataUrl;
  }
}

export function primeVehicleMediaCache(
  assetId: string,
  dataUrl: string,
  mimeType?: string
): string {
  const displayUrl = dataUrlToDisplayUrl(dataUrl, mimeType);
  memoryDisplayCache.set(assetId, displayUrl);
  void writeToIdb(assetId, dataUrl);
  return displayUrl;
}

/**
 * Persists a single full-resolution vehicle photo or Japanese auction sheet (JPG/PNG/WebP/PDF)
 * inside its own dedicated Firestore document (`vehicleMedia/{assetId}`), automatically chunking
 * larger PDFs into `vehicleMedia/{assetId}/chunks/{i}` so vehicles can store 10–24 full-size
 * photos + auction sheet without ever hitting Firestore's 1 MB per-document limit.
 */
export async function saveVehicleMediaToFirestore(params: {
  stockCode: string;
  fileName: string;
  mimeType: string;
  dataUrl: string;
  sizeBytes?: number;
  onProgress?: (percent: number) => void;
}): Promise<{ assetId: string; url: string; storagePath: string }> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Please sign in as an active staff member before uploading vehicle files.');
  }

  const assetId = generateMediaAssetId();
  const safeStockCode =
    (params.stockCode || 'UNASSIGNED')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .slice(0, 40) || 'UNASSIGNED';
  const safeFileName = (params.fileName || 'vehicle-asset').trim().slice(0, 180);
  const safeMimeType = (params.mimeType || 'image/webp').trim().slice(0, 80);
  const rawDataUrl = params.dataUrl;

  const needsChunking = rawDataUrl.length > SINGLE_DOC_MAX_CHARS;
  const chunks: string[] = [];
  if (needsChunking) {
    for (let offset = 0; offset < rawDataUrl.length; offset += CHUNK_SIZE_CHARS) {
      chunks.push(rawDataUrl.slice(offset, offset + CHUNK_SIZE_CHARS));
    }
    if (chunks.length >= 30) {
      throw new Error('File is too large for cloud storage. Please keep files under 15 MB.');
    }
  }

  params.onProgress?.(35);

  const parentRef = doc(db, 'vehicleMedia', assetId);
  try {
    await setDoc(parentRef, {
      stockCode: safeStockCode,
      fileName: safeFileName,
      mimeType: safeMimeType,
      chunkCount: chunks.length,
      dataUrl: needsChunking ? '' : rawDataUrl,
      sizeBytes: Math.max(0, Math.round(params.sizeBytes ?? rawDataUrl.length)),
      uploadedByUid: uid,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `vehicleMedia/${assetId}`);
  }

  if (needsChunking) {
    for (let i = 0; i < chunks.length; i++) {
      const chunkRef = doc(db, 'vehicleMedia', assetId, 'chunks', String(i));
      try {
        await setDoc(chunkRef, {
          index: i,
          chunk: chunks[i],
          uploadedByUid: uid,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.CREATE,
          `vehicleMedia/${assetId}/chunks/${i}`
        );
      }
      const pct = Math.min(98, 40 + Math.round(((i + 1) / chunks.length) * 58));
      params.onProgress?.(pct);
    }
  } else {
    params.onProgress?.(95);
  }

  primeVehicleMediaCache(assetId, rawDataUrl, safeMimeType);
  params.onProgress?.(100);

  return {
    assetId,
    url: `${FIRESTORE_MEDIA_PREFIX}${assetId}`,
    storagePath: `vehicleMedia/${assetId}`,
  };
}

export async function resolveVehicleMediaUrl(url?: string | null): Promise<string> {
  if (!url) return '';
  if (!isFirestoreMediaUrl(url)) return url;

  const assetId = extractFirestoreMediaId(url);
  if (!assetId) return '';

  const memHit = memoryDisplayCache.get(assetId);
  if (memHit) return memHit;

  const existingPromise = inFlightResolutions.get(assetId);
  if (existingPromise) return existingPromise;

  const work = (async () => {
    try {
      const idbHit = await readFromIdb(assetId);
      if (idbHit) {
        const displayUrl = dataUrlToDisplayUrl(idbHit);
        memoryDisplayCache.set(assetId, displayUrl);
        return displayUrl;
      }

      const snap = await getDoc(doc(db, 'vehicleMedia', assetId));
      if (!snap.exists()) return '';

      const data = snap.data() as StoredMediaDoc;
      const chunkCount = Number(data.chunkCount || 0);
      let fullDataUrl = typeof data.dataUrl === 'string' ? data.dataUrl : '';

      if (chunkCount > 0) {
        const chunkSnaps = await Promise.all(
          Array.from({ length: chunkCount }, (_, i) =>
            getDoc(doc(db, 'vehicleMedia', assetId, 'chunks', String(i)))
          )
        );
        const parts: string[] = [];
        for (const cSnap of chunkSnaps) {
          if (!cSnap.exists()) return '';
          const cData = cSnap.data() as StoredChunkDoc;
          parts.push(typeof cData.chunk === 'string' ? cData.chunk : '');
        }
        fullDataUrl = parts.join('');
      }

      if (!fullDataUrl) return '';
      return primeVehicleMediaCache(assetId, fullDataUrl, data.mimeType);
    } catch (err) {
      console.warn(`Failed to resolve vehicle media ${assetId}:`, err);
      return '';
    } finally {
      inFlightResolutions.delete(assetId);
    }
  })();

  inFlightResolutions.set(assetId, work);
  return work;
}

export function useResolvedMediaUrl(src?: string | null): {
  resolvedUrl: string;
  loading: boolean;
  error: boolean;
} {
  const isFsMedia = isFirestoreMediaUrl(src);
  const initialCached =
    isFsMedia && src
      ? memoryDisplayCache.get(extractFirestoreMediaId(src)) || ''
      : src || '';

  const [resolvedUrl, setResolvedUrl] = useState<string>(initialCached);
  const [loading, setLoading] = useState<boolean>(isFsMedia && !initialCached);
  const [error, setError] = useState<boolean>(false);

  useEffect(() => {
    if (!src) {
      setResolvedUrl('');
      setLoading(false);
      setError(false);
      return;
    }

    if (!isFirestoreMediaUrl(src)) {
      setResolvedUrl(src);
      setLoading(false);
      setError(false);
      return;
    }

    const assetId = extractFirestoreMediaId(src);
    const cached = memoryDisplayCache.get(assetId);
    if (cached) {
      setResolvedUrl(cached);
      setLoading(false);
      setError(false);
      return;
    }

    let active = true;
    setLoading(true);
    setError(false);

    void resolveVehicleMediaUrl(src).then((url) => {
      if (!active) return;
      if (url) {
        setResolvedUrl(url);
        setError(false);
      } else {
        setResolvedUrl('');
        setError(true);
      }
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [src]);

  return { resolvedUrl, loading, error };
}
