export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyD0mMI5Shtu3q857gY_v9DwhqRn_iz8Qnc",
  authDomain: "adnan-s-diary.firebaseapp.com",
  projectId: "adnan-s-diary",
  storageBucket: "adnan-s-diary.firebasestorage.app",
  messagingSenderId: "642178471156",
  appId: "1:642178471156:web:e8e05f43cf259741dffaa1",
  measurementId: "G-PXHN81WKBM"
};

export const firebaseConfig = FIREBASE_CONFIG;

export const DRIVE_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbxdK-88bp44NyqJUGHfxXEwN1vJPDdnRL8CMab1_VgCebAExmjVp7_fngVieATOsiHSdQ/exec";

export function isFirebaseReady() {
  return Boolean(FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.projectId && FIREBASE_CONFIG.appId);
}

export function isDriveReady() {
  return Boolean(DRIVE_SCRIPT_URL && DRIVE_SCRIPT_URL.startsWith('http'));
}
