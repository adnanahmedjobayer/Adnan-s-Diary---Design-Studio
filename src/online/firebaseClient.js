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
  initializeFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc
} from 'firebase/firestore';
import { FIREBASE_CONFIG, isFirebaseReady } from './firebaseConfig';

export const OWNER_EMAIL = 'akborhosen002@gmail.com';

export function isOwnerUser(user) {
  return Boolean(
    user &&
    String(user.email || '').trim().toLowerCase() === OWNER_EMAIL
  );
}

let appInstance = null;
let authInstance = null;
let dbInstance = null;
let providerInstance = null;
let signInLock = null;

let assetsMemCache = { items: [], at: 0 };
let quotesMemCache = { items: [], at: 0 };
let notifsMemCache = { items: [], at: 0 };

function ensureFirebase() {
  if (!isFirebaseReady()) return null;
  if (!appInstance) {
    appInstance = getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
    authInstance = getAuth(appInstance);
    try {
      dbInstance = initializeFirestore(appInstance, {
        experimentalForceLongPolling: true
      });
    } catch {
      dbInstance = getFirestore(appInstance);
    }
    providerInstance = new GoogleAuthProvider();
    providerInstance.setCustomParameters({ prompt: 'select_account' });
    getRedirectResult(authInstance).catch(() => {});
  }
  return { app: appInstance, auth: authInstance, db: dbInstance, provider: providerInstance };
}

export function getSharedFirebase() {
  return ensureFirebase();
}

export function getCachedCommunityAssets() {
  return assetsMemCache.items;
}

export function getCachedCommunityQuotes() {
  return quotesMemCache.items;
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
  if (signInLock) return signInLock;

  signInLock = (async () => {
    try {
      const res = await signInWithPopup(fb.auth, fb.provider);
      return res.user;
    } catch (err) {
      const code = err?.code || '';
      if (
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        await signInWithRedirect(fb.auth, fb.provider);
        return null;
      }
      if (code === 'auth/popup-closed-by-user') {
        return null;
      }
      throw err;
    } finally {
      signInLock = null;
    }
  })();

  return signInLock;
}

export async function signOutGoogle() {
  const fb = ensureFirebase();
  if (!fb) return;
  await signOut(fb.auth);
}

export async function fetchAppNotifications(force = false) {
  const fb = ensureFirebase();
  if (!fb) return [];
  if (!force && notifsMemCache.items.length > 0 && Date.now() - notifsMemCache.at < 60000) {
    return notifsMemCache.items;
  }
  const col = collection(fb.db, 'app_notifications');
  const q = query(col, orderBy('createdAt', 'desc'), limit(25));
  const snap = await getDocs(q);
  const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  notifsMemCache = { items: list, at: Date.now() };
  return list;
}

export async function createAppNotification({ type = 'update', version = '', title, message }) {
  const fb = ensureFirebase();
  if (!fb) throw new Error('Firebase config missing');
  const col = collection(fb.db, 'app_notifications');
  const baseData = {
    type: type === 'notice' ? 'notice' : 'update',
    version: String(version || '').trim(),
    title: String(title || '').trim(),
    message: String(message || '').trim()
  };
  const docRef = await addDoc(col, {
    ...baseData,
    createdAt: serverTimestamp()
  });
  const localItem = { id: docRef.id, ...baseData, createdAt: { seconds: Math.floor(Date.now() / 1000) } };
  notifsMemCache = { items: [localItem, ...notifsMemCache.items], at: Date.now() };
  return localItem;
}

export async function deleteAppNotification(notifId) {
  const fb = ensureFirebase();
  if (!fb || !notifId) return;
  notifsMemCache = {
    ...notifsMemCache,
    items: notifsMemCache.items.filter((x) => x.id !== notifId)
  };
  await deleteDoc(doc(fb.db, 'app_notifications', notifId));
}

export async function fetchCommunityAssets(force = false) {
  const fb = ensureFirebase();
  if (!fb) return [];
  if (!force && assetsMemCache.items.length > 0 && Date.now() - assetsMemCache.at < 60000) {
    return assetsMemCache.items;
  }
  const col = collection(fb.db, 'community_assets');
  const q = query(col, orderBy('createdAt', 'desc'), limit(80));
  const snap = await getDocs(q);
  const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  assetsMemCache = { items: list, at: Date.now() };
  return list;
}

export async function createCommunityAsset(payload) {
  const fb = ensureFirebase();
  if (!fb) throw new Error('Firebase config missing');
  const col = collection(fb.db, 'community_assets');
  const baseData = { ...payload, likesCount: 0, likedBy: [], downloadsCount: 0 };
  const docRef = await addDoc(col, { ...baseData, createdAt: serverTimestamp() });
  const localItem = { id: docRef.id, ...baseData, createdAt: { seconds: Math.floor(Date.now() / 1000) } };
  assetsMemCache = { items: [localItem, ...assetsMemCache.items], at: Date.now() };
  return localItem;
}

export async function updateCommunityAsset(assetId, patch) {
  const fb = ensureFirebase();
  if (!fb || !assetId) throw new Error('Firebase config missing');
  const cleanPatch = {};
  if (typeof patch?.title === 'string') cleanPatch.title = patch.title.trim();
  if (typeof patch?.category === 'string') cleanPatch.category = patch.category;
  await updateDoc(doc(fb.db, 'community_assets', assetId), cleanPatch);
  assetsMemCache = {
    ...assetsMemCache,
    items: assetsMemCache.items.map((x) => (x.id === assetId ? { ...x, ...cleanPatch } : x))
  };
  return cleanPatch;
}

export async function toggleAssetLike(assetId, uid, currentlyLiked) {
  const fb = ensureFirebase();
  if (!fb || !uid) return;
  assetsMemCache = {
    ...assetsMemCache,
    items: assetsMemCache.items.map((x) => {
      if (x.id !== assetId) return x;
      const prev = Array.isArray(x.likedBy) ? x.likedBy : [];
      const nextLiked = currentlyLiked ? prev.filter((u) => u !== uid) : [...prev, uid];
      return { ...x, likedBy: nextLiked, likesCount: Math.max(0, (x.likesCount || 0) + (currentlyLiked ? -1 : 1)) };
    })
  };
  await updateDoc(doc(fb.db, 'community_assets', assetId), {
    likedBy: currentlyLiked ? arrayRemove(uid) : arrayUnion(uid),
    likesCount: increment(currentlyLiked ? -1 : 1)
  });
}

export async function incrementAssetDownload(assetId) {
  const fb = ensureFirebase();
  if (!fb || !assetId) return;
  try {
    await updateDoc(doc(fb.db, 'community_assets', assetId), { downloadsCount: increment(1) });
  } catch {}
}

export async function deleteCommunityAsset(assetId) {
  const fb = ensureFirebase();
  if (!fb) return;
  assetsMemCache = { ...assetsMemCache, items: assetsMemCache.items.filter((x) => x.id !== assetId) };
  await deleteDoc(doc(fb.db, 'community_assets', assetId));
}

export async function fetchCommunityQuotes(force = false) {
  const fb = ensureFirebase();
  if (!fb) return [];
  if (!force && quotesMemCache.items.length > 0 && Date.now() - quotesMemCache.at < 60000) {
    return quotesMemCache.items;
  }
  const col = collection(fb.db, 'community_quotes');
  const q = query(col, orderBy('createdAt', 'desc'), limit(80));
  const snap = await getDocs(q);
  const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  quotesMemCache = { items: list, at: Date.now() };
  return list;
}

export async function createCommunityQuote(payload) {
  const fb = ensureFirebase();
  if (!fb) throw new Error('Firebase config missing');
  const col = collection(fb.db, 'community_quotes');
  const baseData = { ...payload, likesCount: 0, likedBy: [] };
  const docRef = await addDoc(col, { ...baseData, createdAt: serverTimestamp() });
  const localItem = { id: docRef.id, ...baseData, createdAt: { seconds: Math.floor(Date.now() / 1000) } };
  quotesMemCache = { items: [localItem, ...quotesMemCache.items], at: Date.now() };
  return localItem;
}

export async function updateCommunityQuote(quoteId, patch) {
  const fb = ensureFirebase();
  if (!fb || !quoteId) throw new Error('Firebase config missing');
  const cleanPatch = {};
  if (typeof patch?.text === 'string') cleanPatch.text = patch.text.trim();
  if (typeof patch?.category === 'string') cleanPatch.category = patch.category;
  await updateDoc(doc(fb.db, 'community_quotes', quoteId), cleanPatch);
  quotesMemCache = {
    ...quotesMemCache,
    items: quotesMemCache.items.map((x) => (x.id === quoteId ? { ...x, ...cleanPatch } : x))
  };
  return cleanPatch;
}

export async function toggleQuoteLike(quoteId, uid, currentlyLiked) {
  const fb = ensureFirebase();
  if (!fb || !uid) return;
  quotesMemCache = {
    ...quotesMemCache,
    items: quotesMemCache.items.map((x) => {
      if (x.id !== quoteId) return x;
      const prev = Array.isArray(x.likedBy) ? x.likedBy : [];
      const nextLiked = currentlyLiked ? prev.filter((u) => u !== uid) : [...prev, uid];
      return { ...x, likedBy: nextLiked, likesCount: Math.max(0, (x.likesCount || 0) + (currentlyLiked ? -1 : 1)) };
    })
  };
  await updateDoc(doc(fb.db, 'community_quotes', quoteId), {
    likedBy: currentlyLiked ? arrayRemove(uid) : arrayUnion(uid),
    likesCount: increment(currentlyLiked ? -1 : 1)
  });
}

export async function deleteCommunityQuote(quoteId) {
  const fb = ensureFirebase();
  if (!fb) return;
  quotesMemCache = { ...quotesMemCache, items: quotesMemCache.items.filter((x) => x.id !== quoteId) };
  await deleteDoc(doc(fb.db, 'community_quotes', quoteId));
}
