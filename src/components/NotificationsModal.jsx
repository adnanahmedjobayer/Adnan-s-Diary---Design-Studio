import React, { useEffect, useState } from 'react';
import { Bell, Check, Download, LogIn, RefreshCw, Send, Sparkles, Trash2, WifiOff, X } from 'lucide-react';
import { isOwnerUser, signInWithGoogle } from '../online/firebaseClient';
import {
  forceCleanCacheAndUpdate,
  getNotifPermission,
  requestBrowserNotifPermission
} from '../utils/pwa';
import { showToast } from '../utils/mediaCache';

export default function NotificationsModal({
  open,
  onClose,
  user,
  notifications = [],
  loading = false,
  swUpdateAvailable = false,
  onRefresh,
  onPublishNotification,
  onDeleteNotification
}) {
  const [notifType, setNotifType] = useState('update');
  const [version, setVersion] = useState('v2.0');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [perm, setPerm] = useState(() => getNotifPermission());
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false
  );

  useEffect(() => {
    const syncNet = () => setIsOnline(navigator.onLine !== false);
    window.addEventListener('online', syncNet);
    window.addEventListener('offline', syncNet);
    return () => {
      window.removeEventListener('online', syncNet);
      window.removeEventListener('offline', syncNet);
    };
  }, []);

  if (!open) return null;

  const isOwner = isOwnerUser(user);

  const requireInternet = () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setIsOnline(false);
      showToast('অনলাইনের এই ফিচারটি ব্যবহার করতে Wi-Fi বা মোবাইল ডাটা চালু করুন', 'info');
      return false;
    }
    return true;
  };

  const handleEnableAlerts = async () => {
    const next = await requestBrowserNotifPermission();
    setPerm(next);
    if (next === 'granted') showToast('Notifications enabled!', 'success');
    else if (next === 'denied') showToast('Notifications blocked in browser settings', 'info');
  };

  const handleSend = async () => {
    if (!requireInternet()) return;
    if (!title.trim() || !message.trim()) {
      showToast('Enter title and update details', 'error');
      return;
    }
    setSending(true);
    try {
      await onPublishNotification?.({
        type: notifType,
        version: notifType === 'update' ? version.trim() : '',
        title: title.trim(),
        message: message.trim()
      });
      setTitle('');
      setMessage('');
      showToast('Notification published to all users!', 'success');
    } catch (err) {
      showToast(err?.message || 'Failed to publish', 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="modal-backdrop" style={{ zIndex: 240, padding: 12 }} onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 400, maxHeight: '88dvh', display: 'flex', flexDirection: 'column', padding: 14 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <span style={{ fontSize: 14, fontWeight: 800, color: '#f8fafc', display: 'flex', alignItems: 'center', gap: 7 }}>
            <Bell size={16} color="#38bdf8" /> Updates &amp; Notices
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="layer-close-btn"
              onClick={() => {
                if (requireInternet()) onRefresh?.();
              }}
              title="Refresh"
            >
              <RefreshCw size={13} />
            </button>
            <button type="button" className="layer-close-btn" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        {!isOnline && (
          <div
            style={{
              background: 'rgba(244, 63, 94, 0.14)',
              border: '1px solid rgba(251, 113, 133, 0.45)',
              color: '#fecdd3',
              borderRadius: 10,
              padding: '8px 10px',
              fontSize: 11,
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: 7,
              marginBottom: 10
            }}
          >
            <WifiOff size={14} color="#fb7185" style={{ flexShrink: 0 }} />
            <span>নতুন আপডেট ও নোটিশ দেখতে Wi-Fi বা মোবাইল ডাটা চালু করুন।</span>
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
          {perm !== 'unsupported' && (
            <button
              type="button"
              className={`px-toggle-pill ${perm === 'granted' ? 'on' : ''}`}
              style={{ fontSize: 10.5 }}
              onClick={handleEnableAlerts}
            >
              {perm === 'granted' ? <><Check size={12} /> Alerts On</> : <><Bell size={12} /> Enable Alerts</>}
            </button>
          )}
          {!user && (
            <button
              type="button"
              className="chip-btn"
              style={{ padding: '4px 10px', fontSize: 10.5, display: 'inline-flex', alignItems: 'center', gap: 4 }}
              onClick={() => {
                if (!requireInternet()) return;
                signInWithGoogle().catch(() => showToast('Sign in failed', 'error'));
              }}
            >
              <LogIn size={12} /> Sign In
            </button>
          )}
        </div>

        {swUpdateAvailable && (
          <div
            style={{
              background: 'rgba(2, 132, 199, 0.2)',
              border: '1px solid #38bdf8',
              borderRadius: 12,
              padding: '9px 10px',
              marginBottom: 10,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8
            }}
          >
            <div style={{ fontSize: 11.5, color: '#e0f2fe', fontWeight: 700 }}>
              New app version ready! Clear old cache &amp; update.
            </div>
            <button
              type="button"
              className="btn-primary"
              style={{ background: '#0284c7', padding: '6px 10px', fontSize: 11, whiteSpace: 'nowrap' }}
              onClick={() => {
                if (requireInternet()) forceCleanCacheAndUpdate();
              }}
            >
              <Download size={12} style={{ display: 'inline', marginRight: 4 }} /> Update Now
            </button>
          </div>
        )}

        {isOwner && (
          <div
            style={{
              background: 'rgba(15, 23, 42, 0.9)',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              borderRadius: 12,
              padding: 10,
              marginBottom: 10
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 800, color: '#38bdf8', marginBottom: 6 }}>
              Owner Broadcast (Admin)
            </div>
            <div style={{ display: 'flex', gap: 5, marginBottom: 6 }}>
              <button type="button" className={`px-toggle-pill ${notifType === 'update' ? 'on' : ''}`} onClick={() => setNotifType('update')}>
                App Update
              </button>
              <button type="button" className={`px-toggle-pill ${notifType === 'notice' ? 'on' : ''}`} onClick={() => setNotifType('notice')}>
                Notice
              </button>
              {notifType === 'update' && (
                <input
                  type="text"
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                  placeholder="v2.0"
                  style={{
                    width: 72,
                    background: '#1e293b',
                    border: '1px solid #334155',
                    borderRadius: 8,
                    color: '#f8fafc',
                    fontSize: 11,
                    padding: '4px 8px',
                    outline: 'none'
                  }}
                />
              )}
            </div>
            <input
              type="text"
              className="modal-textarea"
              style={{ marginTop: 0, marginBottom: 6, padding: '6px 9px', fontSize: 12 }}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title (e.g. New Shape Studio & Speed Boost)"
            />
            <textarea
              rows={2}
              className="modal-textarea"
              style={{ marginTop: 0, marginBottom: 7, padding: '6px 9px', fontSize: 11.5 }}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="কী কী আপডেট হয়েছে তা লিখুন..."
            />
            <button
              type="button"
              className="btn-primary"
              style={{ width: '100%', background: '#0284c7', fontSize: 11.5, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
              disabled={sending}
              onClick={handleSend}
            >
              <Send size={13} /> {sending ? 'Sending...' : 'Send to All Users'}
            </button>
          </div>
        )}

        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {loading && notifications.length === 0 && (
            <div style={{ textAlign: 'center', padding: 20, fontSize: 12, color: '#94a3b8' }}>Loading updates...</div>
          )}

          {!loading && notifications.length === 0 && (
            <div style={{ textAlign: 'center', padding: 24, fontSize: 12, color: '#64748b' }}>
              {!isOnline ? 'Wi-Fi বা মোবাইল ডাটা চালু করে Refresh করুন।' : 'No updates or notices yet.'}
            </div>
          )}

          {notifications.map((n) => (
            <div
              key={n.id}
              style={{
                background: 'rgba(15, 23, 42, 0.72)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                borderLeft: `3px solid ${n.type === 'update' ? '#38bdf8' : '#a855f7'}`,
                borderRadius: 12,
                padding: '9px 11px',
                display: 'flex',
                flexDirection: 'column',
                gap: 5
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  <Sparkles size={13} color={n.type === 'update' ? '#38bdf8' : '#c084fc'} />
                  <span style={{ fontSize: 12.5, fontWeight: 800, color: '#f8fafc' }}>{n.title}</span>
                  {n.version && (
                    <span style={{ fontSize: 9.5, fontWeight: 800, background: 'rgba(56,189,248,0.18)', color: '#7dd3fc', padding: '1px 6px', borderRadius: 999 }}>
                      {n.version}
                    </span>
                  )}
                </div>
                {isOwner && (
                  <button
                    type="button"
                    className="layer-close-btn"
                    style={{ width: 22, height: 22, color: '#fda4af' }}
                    onClick={() => {
                      if (requireInternet()) onDeleteNotification?.(n.id);
                    }}
                    title="Delete"
                  >
                    <Trash2 size={11} />
                  </button>
                )}
              </div>

              <div style={{ fontSize: 12, color: '#cbd5e1', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
                {n.message}
              </div>

              {n.type === 'update' && (
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 2 }}>
                  <button
                    type="button"
                    className="chip-btn active"
                    style={{ padding: '4px 10px', fontSize: 10.5, borderColor: '#38bdf8', background: 'rgba(2,132,199,0.28)' }}
                    onClick={() => {
                      if (requireInternet()) forceCleanCacheAndUpdate();
                    }}
                  >
                    <RefreshCw size={11} style={{ display: 'inline', marginRight: 4 }} /> Update &amp; Clear Cache
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
