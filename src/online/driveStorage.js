import { DRIVE_SCRIPT_URL, isDriveReady } from './firebaseConfig';

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx !== -1 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function base64ToBlob(base64, mimeType = 'application/octet-stream') {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

async function postDriveAction(payload, timeoutMs = 30000) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('অনলাইনের এই ফিচারটি ব্যবহার করতে Wi-Fi বা মোবাইল ডাটা চালু করুন');
  }
  if (!isDriveReady()) {
    throw new Error('Google Drive Script URL missing');
  }

  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;

  try {
    const res = await fetch(DRIVE_SCRIPT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      signal: ctrl?.signal
    });

    if (!res.ok) {
      throw new Error(`Google Drive সার্ভার এরর (${res.status})`);
    }

    const rawText = await res.text();
    let data;
    try {
      data = JSON.parse(rawText);
    } catch {
      throw new Error('Google Drive থেকে সঠিক উত্তর পাওয়া যায়নি');
    }
    return data;
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error('সংযোগে বেশি সময় লাগছে, ইন্টারনেট সংযোগ পরীক্ষা করুন');
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('Wi-Fi বা মোবাইল ডাটা চালু করুন');
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function uploadFileToDrive(fileOrBlob, fileName, mimeType = 'application/octet-stream') {
  const base64 = await blobToBase64(fileOrBlob);
  const data = await postDriveAction(
    {
      action: 'upload',
      fileName,
      mimeType,
      base64
    },
    45000
  );

  if (!data?.ok || !data?.fileId) {
    throw new Error(data?.error || 'Drive upload failed');
  }
  return {
    fileId: data.fileId,
    previewUrl: data.previewUrl || `https://lh3.googleusercontent.com/d/${data.fileId}=w400`
  };
}

export async function fetchFileFromDrive(fileId) {
  const data = await postDriveAction(
    {
      action: 'fetch',
      fileId
    },
    30000
  );

  if (!data?.ok || !data?.base64) {
    throw new Error(data?.error || 'Drive download failed');
  }
  const blob = base64ToBlob(data.base64, data.mimeType || 'application/octet-stream');
  return {
    blob,
    name: data.name || 'asset',
    mimeType: data.mimeType || 'application/octet-stream'
  };
}
