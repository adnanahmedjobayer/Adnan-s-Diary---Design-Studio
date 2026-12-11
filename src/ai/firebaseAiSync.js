import { getApps, initializeApp } from 'firebase/app';
import { doc, getDoc, getFirestore, setDoc } from 'firebase/firestore';
import { FIREBASE_CONFIG, isFirebaseReady } from '../online/firebaseConfig';

const AI_COLLECTION = 'ai_owner_model';
const AI_DOC_ID = 'v13';
const AI_META_DOC_ID = 'v13_meta';
const REMOTE_SYNC_AT_KEY = 'adnans_nn_remote_sync_at_v13';

function getAiDb() {
  if (!isFirebaseReady()) {
    throw new Error('Firebase config missing in src/online/firebaseConfig.js');
  }
  const app = getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
  return getFirestore(app);
}

export async function getOwnerDbMetaFromFirebase() {
  const db = getAiDb();
  try {
    const metaSnap = await getDoc(doc(db, AI_COLLECTION, AI_META_DOC_ID));
    if (metaSnap.exists()) {
      const d = metaSnap.data();
      return {
        updatedAt: Number(d?.updatedAt || 0),
        count: Number(d?.count || 0),
        prefetchedRaw: null
      };
    }
  } catch {}

  const snap = await getDoc(doc(db, AI_COLLECTION, AI_DOC_ID));
  if (!snap.exists()) return null;
  const raw = snap.data();
  return {
    updatedAt: Number(raw?.updatedAt || 0),
    count: Number(raw?.count || 0),
    prefetchedRaw: raw
  };
}

export async function loadOwnerDbFromFirebase() {
  const db = getAiDb();
  const snap = await getDoc(doc(db, AI_COLLECTION, AI_DOC_ID));
  if (!snap.exists()) {
    throw new Error('No Owner AI dataset found in Firebase yet');
  }
  const raw = snap.data();
  const parsed = typeof raw?.data === 'string' ? JSON.parse(raw.data) : raw;
  return {
    ...parsed,
    updatedAt: Number(raw?.updatedAt || parsed?.updatedAt || 0)
  };
}

export async function saveOwnerDbToFirebase(payload) {
  const db = getAiDb();
  const updatedAt = Number(payload?.updatedAt || Date.now());
  const normalizedPayload = { ...payload, updatedAt };
  const serialized = JSON.stringify(normalizedPayload);
  const count = Array.isArray(payload?.samples) ? payload.samples.length : 0;
  const version = payload?.version || 'v13-offline-actor-critic';

  await setDoc(doc(db, AI_COLLECTION, AI_DOC_ID), {
    version,
    count,
    updatedAt,
    data: serialized
  });

  try {
    await setDoc(doc(db, AI_COLLECTION, AI_META_DOC_ID), {
      version,
      count,
      updatedAt
    });
  } catch {}

  try {
    localStorage.setItem(REMOTE_SYNC_AT_KEY, String(updatedAt));
  } catch {}

  return { ok: true, count, updatedAt };
}
