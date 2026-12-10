import { getApps, initializeApp } from 'firebase/app';
import { doc, getDoc, getFirestore, setDoc } from 'firebase/firestore';
import { FIREBASE_CONFIG, isFirebaseReady } from '../online/firebaseConfig';

const AI_COLLECTION = 'ai_owner_model';
const AI_DOC_ID = 'v13';

function getAiDb() {
  if (!isFirebaseReady()) {
    throw new Error('Firebase config missing in src/online/firebaseConfig.js');
  }
  const app = getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
  return getFirestore(app);
}

export async function loadOwnerDbFromFirebase() {
  const db = getAiDb();
  const snap = await getDoc(doc(db, AI_COLLECTION, AI_DOC_ID));
  if (!snap.exists()) {
    throw new Error('No Owner AI dataset found in Firebase yet');
  }
  const raw = snap.data();
  if (typeof raw?.data === 'string') {
    return JSON.parse(raw.data);
  }
  return raw;
}

export async function saveOwnerDbToFirebase(payload) {
  const db = getAiDb();
  const serialized = JSON.stringify(payload);
  const count = Array.isArray(payload?.samples) ? payload.samples.length : 0;
  await setDoc(doc(db, AI_COLLECTION, AI_DOC_ID), {
    version: payload?.version || 'v13-offline-actor-critic',
    count,
    updatedAt: Date.now(),
    data: serialized
  });
  return { ok: true, count };
}
