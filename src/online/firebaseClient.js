import { getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut
} from 'firebase/auth';
import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDocs,
  getFirestore,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where
} from 'firebase/firestore';
import { FIREBASE_CONFIG, isFirebaseReady } from './firebaseConfig';

let appInstance = null;
let authInstance = null;
let dbInstance = null;
let providerInstance = null;

function ensureFirebase() {
  if (!isFirebaseReady()) return null;
  if (!appInstance) {
    appInstance = getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
    authInstance = getAuth(appInstance);
    dbInstance = getFirestore(appInstance);
    providerInstance = new GoogleAuthProvider();
    providerInstance.setCustomParameters({ prompt: 'select_account' });
    getRedirectResult(authInstance).catch(() => {});
  }
  return { auth: authInstance, db: dbInstance, provider: providerInstance };
}

export function subscribeAuth(cb) {
  const fb = ensureFirebase();
  if (!fb) {
    cb(null);
    return () => {};
  }
  return onAuthStateChanged(fb.auth, (user) => {
    if (!user) {
      cb(null);
      return;
    }
    cb({
      uid: user.uid,
      name: user.displayName || 'Creator',
      email: user.email || '',
      photo: user.photoURL || ''
    });
  });
}

export async function signInWithGoogle() {
  const fb = ensureFirebase();
  if (!fb) throw new Error('Firebase config missing');
  try {
    const res = await signInWithPopup(fb.auth, fb.provider);
    return res.user;
  } catch (err) {
    const code = err?.code || '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      await signInWithRedirect(fb.auth, fb.provider);
      return null;
    }
    throw err;
  }
}

export async function signOutGoogle() {
  const fb = ensureFirebase();
  if (!fb) return;
  await signOut(fb.auth);
}

export async function fetchCommunityAssets(category = 'all') {
  const fb = ensureFirebase();
  if (!fb) return [];
  const col = collection(fb.db, 'community_assets');
  const q =
    category && category !== 'all'
      ? query(col, where('category', '==', category), orderBy('createdAt', 'desc'), limit(40))
      : query(col, orderBy('createdAt', 'desc'), limit(40));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function createCommunityAsset(payload) {
  const fb = ensureFirebase();
  if (!fb) throw new Error('Firebase config missing');
  const col = collection(fb.db, 'community_assets');
  const docRef = await addDoc(col, {
    ...payload,
    likesCount: 0,
    likedBy: [],
    downloadsCount: 0,
    createdAt: serverTimestamp()
  });
  return docRef.id;
}

export async function toggleAssetLike(assetId, uid, currentlyLiked) {
  const fb = ensureFirebase();
  if (!fb || !uid) return;
  const ref = doc(fb.db, 'community_assets', assetId);
  await updateDoc(ref, {
    likedBy: currentlyLiked ? arrayRemove(uid) : arrayUnion(uid),
    likesCount: increment(currentlyLiked ? -1 : 1)
  });
}

export async function incrementAssetDownload(assetId) {
  const fb = ensureFirebase();
  if (!fb || !assetId) return;
  try {
    await updateDoc(doc(fb.db, 'community_assets', assetId), {
      downloadsCount: increment(1)
    });
  } catch {}
}

export async function deleteCommunityAsset(assetId) {
  const fb = ensureFirebase();
  if (!fb) return;
  await deleteDoc(doc(fb.db, 'community_assets', assetId));
}

export async function fetchCommunityQuotes(category = 'all') {
  const fb = ensureFirebase();
  if (!fb) return [];
  const col = collection(fb.db, 'community_quotes');
  const q =
    category && category !== 'all'
      ? query(col, where('category', '==', category), orderBy('createdAt', 'desc'), limit(50))
      : query(col, orderBy('createdAt', 'desc'), limit(50));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function createCommunityQuote(payload) {
  const fb = ensureFirebase();
  if (!fb) throw new Error('Firebase config missing');
  const col = collection(fb.db, 'community_quotes');
  const docRef = await addDoc(col, {
    ...payload,
    likesCount: 0,
    likedBy: [],
    createdAt: serverTimestamp()
  });
  return docRef.id;
}

export async function toggleQuoteLike(quoteId, uid, currentlyLiked) {
  const fb = ensureFirebase();
  if (!fb || !uid) return;
  const ref = doc(fb.db, 'community_quotes', quoteId);
  await updateDoc(ref, {
    likedBy: currentlyLiked ? arrayRemove(uid) : arrayUnion(uid),
    likesCount: increment(currentlyLiked ? -1 : 1)
  });
}

export async function deleteCommunityQuote(quoteId) {
  const fb = ensureFirebase();
  if (!fb) return;
  await deleteDoc(doc(fb.db, 'community_quotes', quoteId));
}
