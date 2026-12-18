import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, Check, Download, Edit3, FileArchive, Heart, Image as ImageIcon,
  LogIn, LogOut, Plus, RefreshCw, Share2, Trash2, Type, User, WifiOff
} from 'lucide-react';
import { isDriveReady, isFirebaseReady } from './firebaseConfig';
import {
  createCommunityAsset,
  deleteCommunityAsset,
  fetchCommunityAssets,
  getCachedCommunityAssets,
  incrementAssetDownload,
  isOwnerUser,
  signInWithGoogle,
  signOutGoogle,
  toggleAssetLike,
  updateCommunityAsset
} from './firebaseClient';
import { fetchFileFromDrive, uploadFileToDrive } from './driveStorage';
import { extractAdpPreview } from '../utils/adpHandler';
import { showToast } from '../utils/mediaCache';
import { renderShapeSVG } from '../shapes/shapeSvgRenderer';
import './OnlineStudio.css';

const CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'sticker', label: 'Stickers' },
  { id: 'font', label: 'Fonts' },
  { id: 'background', label: 'Backgrounds' },
  { id: 'shape', label: 'Shapes' },
  { id: 'theme', label: 'Themes' }
];

const UPLOAD_CATS = CATEGORIES.filter((c) => c.id !== 'all');

function createQuickThumbData(blob) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const s = 140;
        const c = document.createElement('canvas');
        c.width = s;
        c.height = s;
        const ctx = c.getContext('2d');
        const r = (img.naturalWidth || 1) / (img.naturalHeight || 1);
        let dw = s, dh = s, dx = 0, dy = 0;
        if (r > 1) { dw = s * r; dx = (s - dw) / 2; }
        else { dh = s / r; dy = (s - dh) / 2; }
        ctx.drawImage(img, dx, dy, dw, dh);
        resolve(c.toDataURL('image/webp', 0.72));
      } catch {
        resolve(null);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

function triggerFileSave(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export default function CommunityModal({
  open,
  onClose,
  user,
  userCustomShapes = [],
  onExportCurrentThemeBlob,
  onImportCommunityAsset
}) {
  const [category, setCategory] = useState('all');
  const [onlyMine, setOnlyMine] = useState(false);
  const [allItems, setAllItems] = useState(() => getCachedCommunityAssets());
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false
  );

  const [uploadOpen, setUploadOpen] = useState(false);
  const [upCat, setUpCat] = useState('sticker');
  const [upTitle, setUpTitle] = useState('');
  const [upFile, setUpFile] = useState(null);
  const [selectedShapeId, setSelectedShapeId] = useState('');
  const [uploading, setUploading] = useState(false);

  const [editingAsset, setEditingAsset] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCat, setEditCat] = useState('sticker');
  const [savingEdit, setSavingEdit] = useState(false);

  const profileWrapRef = useRef(null);
  const configured = isFirebaseReady();
  const isAdmin = isOwnerUser(user);

  useEffect(() => {
    const syncNet = () => setIsOnline(navigator.onLine !== false);
    window.addEventListener('online', syncNet);
    window.addEventListener('offline', syncNet);
    return () => {
      window.removeEventListener('online', syncNet);
      window.removeEventListener('offline', syncNet);
    };
  }, []);

  useEffect(() => {
    const closeMenu = (e) => {
      if (profileWrapRef.current && !profileWrapRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', closeMenu);
    return () => document.removeEventListener('pointerdown', closeMenu);
  }, []);

  const requireInternet = () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setIsOnline(false);
      showToast('অনলাইনের এই ফিচারটি ব্যবহার করতে Wi-Fi বা মোবাইল ডাটা চালু করুন', 'info');
      return false;
    }
    return true;
  };

  const loadList = async (force = false) => {
    if (!configured || !requireInternet()) return;
    if (!allItems.length) setLoading(true);
    try {
      const list = await fetchCommunityAssets(force);
      setAllItems(list);
    } catch (err) {
      showToast(err?.message || 'Failed to load community', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && configured && navigator.onLine !== false) {
      loadList(false);
    }
    if (!open) {
      setMenuOpen(false);
      setEditingAsset(null);
    }
  }, [open, configured]);

  const filteredItems = useMemo(() => {
    return allItems.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (onlyMine && (!user || item.authorUid !== user.uid)) return false;
      return true;
    });
  }, [allItems, category, onlyMine, user]);

  if (!open) return null;

  const handleAuthClick = async () => {
    setMenuOpen(false);
    if (!requireInternet()) return;
    if (!configured) {
      showToast('Add Firebase config first', 'error');
      return;
    }
    try {
      if (user) {
        await signOutGoogle();
        setOnlyMine(false);
        setUploadOpen(false);
        setEditingAsset(null);
        showToast('Signed out', 'info');
      } else {
        await signInWithGoogle();
      }
    } catch (err) {
      showToast(err?.message || 'Sign in failed', 'error');
    }
  };

  const handlePlusClick = () => {
    setMenuOpen(false);
    if (!requireInternet()) return;
    if (!user) {
      showToast('Sign in to upload', 'info');
      setMenuOpen(true);
      return;
    }
    setUploadOpen((v) => !v);
  };

  const handleSubmitUpload = async () => {
    if (!requireInternet()) return;
    if (!user) {
      showToast('Sign in to upload', 'info');
      return;
    }
    if (!upTitle.trim()) {
      showToast('Enter a title', 'error');
      return;
    }
    setUploading(true);
    try {
      let createdItem = null;
      if (upCat === 'shape') {
        const picked = userCustomShapes.find((s) => s.id === selectedShapeId);
        if (!picked?.customShape) {
          showToast('Select a custom shape', 'error');
          setUploading(false);
          return;
        }
        createdItem = await createCommunityAsset({
          category: 'shape',
          title: upTitle.trim(),
          customShape: picked.customShape,
          color: picked.color || '#fda4af',
          authorUid: user.uid,
          authorName: user.name,
          authorPhoto: user.photo
        });
      } else {
        if (!isDriveReady()) {
          showToast('Add Google Drive Script URL first', 'error');
          setUploading(false);
          return;
        }
        let fileBlob = upFile;
        let fileName = upFile?.name || `${upTitle.trim()}.${upCat === 'theme' ? 'adp' : 'png'}`;
        let mimeType = upFile?.type || 'application/octet-stream';
        let thumbData = null;

        if (upCat === 'theme' && !fileBlob && onExportCurrentThemeBlob) {
          const built = await onExportCurrentThemeBlob(upTitle.trim());
          fileBlob = built.adpBlob;
          fileName = `${upTitle.trim().replace(/\s+/g, '-').toLowerCase()}.adp`;
          mimeType = 'application/octet-stream';
          if (built.thumbBlob) {
            thumbData = await createQuickThumbData(built.thumbBlob);
          }
        }

        if (!fileBlob) {
          showToast('Select a file to upload', 'error');
          setUploading(false);
          return;
        }

        if (upCat === 'theme' && !thumbData) {
          try {
            const ex = await extractAdpPreview(fileBlob);
            if (ex?.thumbnail) {
              const res = await fetch(ex.thumbnail);
              const tBlob = await res.blob();
              thumbData = await createQuickThumbData(tBlob);
            }
          } catch {}
        } else if ((upCat === 'sticker' || upCat === 'background') && !thumbData) {
          thumbData = await createQuickThumbData(fileBlob);
        }

        const ext = (fileName.split('.').pop() || '').toLowerCase();
        const uploaded = await uploadFileToDrive(fileBlob, fileName, mimeType);

        createdItem = await createCommunityAsset({
          category: upCat,
          title: upTitle.trim(),
          driveFileId: uploaded.fileId,
          previewUrl: uploaded.previewUrl,
          thumbData: thumbData || null,
          ext,
          authorUid: user.uid,
          authorName: user.name,
          authorPhoto: user.photo
        });
      }

      if (createdItem) {
        setAllItems((prev) => [createdItem, ...prev]);
      }
      showToast('Published to Community', 'success');
      setUploadOpen(false);
      setUpTitle('');
      setUpFile(null);
      setSelectedShapeId('');
    } catch (err) {
      showToast(err?.message || 'Upload failed', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleOpenEdit = (item) => {
    setEditingAsset(item);
    setEditTitle(item.title || '');
    setEditCat(item.category || 'sticker');
  };

  const handleSaveEdit = async () => {
    if (!editingAsset || !requireInternet()) return;
    const cleanTitle = editTitle.trim();
    if (!cleanTitle) {
      showToast('Title cannot be empty', 'error');
      return;
    }
    setSavingEdit(true);
    try {
      const updated = await updateCommunityAsset(editingAsset.id, {
        title: cleanTitle,
        category: editCat
      });
      setAllItems((prev) =>
        prev.map((x) => (x.id === editingAsset.id ? { ...x, ...updated } : x))
      );
      setEditingAsset(null);
      showToast('Asset updated', 'success');
    } catch (err) {
      showToast(err?.message || 'Update failed', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleLike = async (item) => {
    if (!requireInternet()) return;
    if (!user) {
      showToast('Sign in to like', 'info');
      return;
    }
    const likedList = Array.isArray(item.likedBy) ? item.likedBy : [];
    const isLiked = likedList.includes(user.uid);

    setAllItems((prev) =>
      prev.map((x) => {
        if (x.id !== item.id) return x;
        const nextLiked = isLiked
          ? likedList.filter((u) => u !== user.uid)
          : [...likedList, user.uid];
        return {
          ...x,
          likedBy: nextLiked,
          likesCount: Math.max(0, (x.likesCount || 0) + (isLiked ? -1 : 1))
        };
      })
    );

    try {
      await toggleAssetLike(item.id, user.uid, isLiked);
    } catch {
      loadList(true);
    }
  };

  const handleShare = async (item) => {
    const shareText = `${item.title} (${item.category}) by ${item.authorName || 'Creator'} on Adnan's Diary`;
    try {
      if (navigator.share) {
        await navigator.share({ title: item.title, text: shareText, url: window.location.href });
        return;
      }
      await navigator.clipboard?.writeText(`${shareText} - ${window.location.href}`);
      showToast('Share link copied', 'success');
    } catch {}
  };

  const handleDownload = async (item) => {
    if (busyId) return;
    if (item.category !== 'shape' && !requireInternet()) return;
    setBusyId(item.id);
    try {
      if (item.category === 'shape') {
        await onImportCommunityAsset?.({ category: 'shape', item });
        if (navigator.onLine !== false) incrementAssetDownload(item.id);
        return;
      }

      const fetched = await fetchFileFromDrive(item.driveFileId);
      const safeTitle = (item.title || 'asset').replace(/[\\/:*?"<>|]/g, '-');
      const ext = item.ext || (item.category === 'font' ? 'ttf' : item.category === 'theme' ? 'adp' : 'png');
      const fullName = `${safeTitle}.${ext}`;
      const file = new File([fetched.blob], fullName, { type: fetched.mimeType });

      await onImportCommunityAsset?.({ category: item.category, item, file, blob: fetched.blob });
      triggerFileSave(fetched.blob, fullName);
      incrementAssetDownload(item.id);
    } catch (err) {
      showToast(err?.message || 'Download failed', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item) => {
    if (!requireInternet()) return;
    try {
      await deleteCommunityAsset(item.id);
      setAllItems((prev) => prev.filter((x) => x.id !== item.id));
      if (editingAsset?.id === item.id) setEditingAsset(null);
      showToast('Deleted', 'info');
    } catch {
      showToast('Delete failed', 'error');
    }
  };

  const acceptForCat =
    upCat === 'font'
      ? '.ttf,.otf,.woff,.woff2'
      : upCat === 'theme'
      ? '.adp,.zip'
      : 'image/*,.svg';

  return (
    <div className="onl-overlay">
      <div className="onl-header">
        <div className="onl-left">
          <button type="button" className="onl-back-btn" onClick={onClose} title="Back">
            <ArrowLeft size={16} />
          </button>
          <div className="onl-title">
            <span>Community</span>
            {onlyMine && (
              <span className="onl-filter-tag" onClick={() => setOnlyMine(false)}>
                Mine ×
              </span>
            )}
          </div>
        </div>

        <div className="onl-right">
          <button
            type="button"
            className="onl-plus-btn"
            onClick={handlePlusClick}
            title="Upload"
          >
            <Plus size={18} />
          </button>

          <div className="onl-profile-wrap" ref={profileWrapRef}>
            <button
              type="button"
              className={`onl-profile-btn ${user ? 'online' : ''}`}
              onClick={() => setMenuOpen((v) => !v)}
              title="Account"
            >
              {user?.photo ? (
                <img src={user.photo} alt="" referrerPolicy="no-referrer" />
              ) : user ? (
                <span style={{ fontSize: 13, fontWeight: 800 }}>{(user.name || 'U')[0]}</span>
              ) : (
                <User size={16} />
              )}
            </button>

            {menuOpen && (
              <div className="onl-dropdown">
                <div className="onl-drop-user">
                  {user?.photo ? (
                    <img src={user.photo} alt="" className="onl-avatar" referrerPolicy="no-referrer" />
                  ) : (
                    <span className="onl-avatar">{user ? (user.name || 'U')[0] : 'G'}</span>
                  )}
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="onl-drop-name">{user ? user.name : 'Guest User'}</div>
                    <div className="onl-drop-email">
                      {user ? user.email : 'Sign in to upload & like'}
                    </div>
                  </div>
                </div>

                {user && (
                  <button
                    type="button"
                    className={`onl-drop-item ${onlyMine ? 'active' : ''}`}
                    onClick={() => {
                      setOnlyMine((v) => !v);
                      setMenuOpen(false);
                    }}
                  >
                    <Check size={14} style={{ opacity: onlyMine ? 1 : 0.35 }} />
                    <span>My Uploads</span>
                  </button>
                )}

                <button
                  type="button"
                  className="onl-drop-item"
                  onClick={() => {
                    setMenuOpen(false);
                    loadList(true);
                  }}
                >
                  <RefreshCw size={14} />
                  <span>Refresh</span>
                </button>

                <button
                  type="button"
                  className={`onl-drop-item ${user ? 'danger' : 'active'}`}
                  onClick={handleAuthClick}
                >
                  {user ? <LogOut size={14} /> : <LogIn size={14} />}
                  <span>{user ? 'Sign Out' : 'Sign In with Google'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="onl-tabs hide-scrollbar">
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            className={`chip-btn ${category === c.id ? 'active' : ''}`}
            style={{ padding: '4px 11px', fontSize: 11 }}
            onClick={() => setCategory(c.id)}
          >
            {c.label}
          </button>
        ))}
      </div>

      <div className="onl-body">
        {!isOnline && (
          <div
            style={{
              background: 'rgba(244, 63, 94, 0.14)',
              border: '1px solid rgba(251, 113, 133, 0.45)',
              color: '#fecdd3',
              borderRadius: 12,
              padding: '9px 11px',
              fontSize: 11.5,
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              maxWidth: 460,
              margin: '0 auto 12px'
            }}
          >
            <WifiOff size={15} color="#fb7185" style={{ flexShrink: 0 }} />
            <span>ইন্টারনেট সংযোগ নেই — অনলাইনের এই ফিচারটি ব্যবহার করতে Wi-Fi বা মোবাইল ডাটা চালু করুন।</span>
          </div>
        )}

        {!configured && (
          <div className="onl-empty">
            Firebase and Google Drive URL are not configured yet in src/online/firebaseConfig.js.
          </div>
        )}

        {uploadOpen && user && (
          <div className="onl-compose">
            <div style={{ fontSize: 12, fontWeight: 800, marginBottom: 8, color: '#38bdf8' }}>
              Upload to Community
            </div>

            <div className="scroll-row" style={{ marginBottom: 8 }}>
              {UPLOAD_CATS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`px-toggle-pill ${upCat === c.id ? 'on' : ''}`}
                  onClick={() => {
                    setUpCat(c.id);
                    setUpFile(null);
                  }}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <input
              type="text"
              className="modal-textarea"
              style={{ marginTop: 0, marginBottom: 8, padding: '7px 10px', fontSize: 12 }}
              value={upTitle}
              onChange={(e) => setUpTitle(e.target.value)}
              placeholder="Title..."
            />

            {upCat === 'shape' ? (
              <div style={{ marginBottom: 8 }}>
                <div className="scroll-row">
                  {userCustomShapes.map((sh) => (
                    <div
                      key={sh.id}
                      className="shape-item"
                      style={{
                        borderColor: selectedShapeId === sh.id ? '#38bdf8' : 'rgba(255,255,255,0.12)',
                        background: selectedShapeId === sh.id ? 'rgba(56,189,248,0.18)' : undefined
                      }}
                      onClick={() => {
                        setSelectedShapeId(sh.id);
                        if (!upTitle.trim()) setUpTitle(sh.label || 'Custom Shape');
                      }}
                    >
                      <div style={{ width: 26, height: 26 }}>
                        {renderShapeSVG('custom', sh.color || '#fda4af', 0.95, null, 0, sh.customShape, `up_${sh.id}`)}
                      </div>
                    </div>
                  ))}
                  {userCustomShapes.length === 0 && (
                    <span style={{ fontSize: 11, color: '#94a3b8' }}>Save a custom shape in Shape Builder first.</span>
                  )}
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                <label className="chip-btn active" style={{ fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <ImageIcon size={12} /> {upFile ? upFile.name : 'Choose File'}
                  <input
                    type="file"
                    accept={acceptForCat}
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      setUpFile(f);
                      if (f && !upTitle.trim()) {
                        setUpTitle(f.name.replace(/\.[^/.]+$/, '').replace(/[-_]+/g, ' '));
                      }
                    }}
                  />
                </label>
                {upCat === 'theme' && !upFile && (
                  <span style={{ fontSize: 10.5, color: '#94a3b8', alignSelf: 'center' }}>
                    Or leave blank to upload current canvas
                  </span>
                )}
              </div>
            )}

            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={() => setUploadOpen(false)}>Cancel</button>
              <button
                type="button"
                className="btn-primary"
                style={{ background: '#0284c7' }}
                disabled={uploading}
                onClick={handleSubmitUpload}
              >
                {uploading ? 'Uploading...' : 'Publish'}
              </button>
            </div>
          </div>
        )}

        {configured && loading && filteredItems.length === 0 && (
          <div className="onl-grid">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="onl-skel-card">
                <div className="onl-skel-box"><div className="theme-shimmer" /></div>
                <div className="onl-skel-line" style={{ width: '75%' }}><div className="theme-shimmer" /></div>
                <div className="onl-skel-line" style={{ width: '50%' }}><div className="theme-shimmer" /></div>
              </div>
            ))}
          </div>
        )}

        {configured && !loading && filteredItems.length === 0 && (
          <div className="onl-empty">
            {!isOnline ? 'Wi-Fi বা মোবাইল ডাটা চালু করে Refresh করুন।' : 'No items in this category yet.'}
          </div>
        )}

        {configured && filteredItems.length > 0 && (
          <div className="onl-grid">
            {filteredItems.map((item) => {
              const isLiked = Boolean(user && Array.isArray(item.likedBy) && item.likedBy.includes(user.uid));
              const canManage = Boolean(user && (user.uid === item.authorUid || isAdmin));
              const thumb = item.thumbData || item.previewUrl;

              return (
                <div key={item.id} className="onl-card">
                  {canManage && (
                    <>
                      <button
                        type="button"
                        className="asset-del-btn"
                        style={{ right: 17, background: '#0284c7' }}
                        onClick={() => handleOpenEdit(item)}
                        title="Edit"
                      >
                        <Edit3 size={9} />
                      </button>
                      <button
                        type="button"
                        className="asset-del-btn"
                        onClick={() => handleDelete(item)}
                        title="Delete"
                      >
                        <Trash2 size={9} />
                      </button>
                    </>
                  )}

                  <div className="onl-preview cp-checker">
                    <span className="onl-cat-badge">{item.category}</span>
                    {item.category === 'shape' && item.customShape ? (
                      <div style={{ width: '62%', height: '62%' }}>
                        {renderShapeSVG('custom', item.color || '#fda4af', 0.95, null, 0, item.customShape, `cm_${item.id}`)}
                      </div>
                    ) : item.category === 'font' ? (
                      <div style={{ textAlign: 'center', padding: 8 }}>
                        <Type size={30} color="#38bdf8" />
                        <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 4 }}>
                          {(item.ext || 'TTF').toUpperCase()}
                        </div>
                      </div>
                    ) : thumb ? (
                      <img
                        src={thumb}
                        alt={item.title}
                        loading="lazy"
                        style={{
                          width: '100%',
                          height: '100%',
                          objectFit: item.category === 'sticker' ? 'contain' : 'cover',
                          padding: item.category === 'sticker' ? 8 : 0
                        }}
                      />
                    ) : (
                      <FileArchive size={28} color="#94a3b8" />
                    )}
                  </div>

                  <div className="onl-card-title">{item.title}</div>

                  <div className="onl-author">
                    {item.authorPhoto ? (
                      <img src={item.authorPhoto} alt="" className="onl-avatar" style={{ width: 18, height: 18 }} referrerPolicy="no-referrer" />
                    ) : (
                      <span className="onl-avatar" style={{ width: 18, height: 18, fontSize: 9 }}>
                        {(item.authorName || 'C')[0]}
                      </span>
                    )}
                    <span className="onl-author-name">{item.authorName || 'Creator'}</span>
                  </div>

                  <div className="onl-actions">
                    <button
                      type="button"
                      className={`onl-act-btn ${isLiked ? 'liked' : ''}`}
                      onClick={() => handleLike(item)}
                    >
                      <Heart size={12} fill={isLiked ? 'currentColor' : 'none'} />
                      <span>{item.likesCount || 0}</span>
                    </button>

                    <button
                      type="button"
                      className="onl-act-btn"
                      onClick={() => handleShare(item)}
                      title="Share"
                    >
                      <Share2 size={12} />
                    </button>

                    <button
                      type="button"
                      className="onl-act-btn dl"
                      disabled={busyId === item.id}
                      onClick={() => handleDownload(item)}
                      title="Download"
                    >
                      <Download size={12} />
                      <span>{busyId === item.id ? '...' : 'Get'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {editingAsset && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 260 }}
          onClick={() => !savingEdit && setEditingAsset(null)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h4 style={{ marginBottom: 8 }}>Edit Asset</h4>
            <div className="scroll-row" style={{ marginBottom: 8 }}>
              {UPLOAD_CATS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`px-toggle-pill ${editCat === c.id ? 'on' : ''}`}
                  onClick={() => setEditCat(c.id)}
                >
                  {c.label}
                </button>
              ))}
            </div>
            <input
              type="text"
              autoFocus
              className="modal-textarea"
              style={{ marginTop: 4, marginBottom: 12, padding: '8px 10px', fontSize: 13 }}
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSaveEdit();
              }}
              placeholder="Title..."
            />
            <div className="modal-actions">
              <button
                type="button"
                className="btn-secondary"
                disabled={savingEdit}
                onClick={() => setEditingAsset(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                style={{ background: '#0284c7' }}
                disabled={savingEdit}
                onClick={handleSaveEdit}
              >
                {savingEdit ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
