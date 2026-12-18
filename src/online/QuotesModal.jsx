import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, Check, Copy, Edit3, Heart, LogIn, LogOut, Plus,
  RefreshCw, Share2, Trash2, User, WifiOff
} from 'lucide-react';
import { isFirebaseReady } from './firebaseConfig';
import {
  createCommunityQuote,
  deleteCommunityQuote,
  fetchCommunityQuotes,
  getCachedCommunityQuotes,
  isOwnerUser,
  signInWithGoogle,
  signOutGoogle,
  toggleQuoteLike,
  updateCommunityQuote
} from './firebaseClient';
import { showToast } from '../utils/mediaCache';
import './OnlineStudio.css';

const QUOTE_CATS = [
  { id: 'all', label: 'All' },
  { id: 'love', label: 'Love' },
  { id: 'sad', label: 'Sad' },
  { id: 'islamic', label: 'Islamic' },
  { id: 'motivation', label: 'Motivation' },
  { id: 'diary', label: 'Diary' }
];

const POST_CATS = QUOTE_CATS.filter((c) => c.id !== 'all');

export default function QuotesModal({
  open,
  onClose,
  user,
  onUseQuote
}) {
  const [category, setCategory] = useState('all');
  const [onlyMine, setOnlyMine] = useState(false);
  const [allQuotes, setAllQuotes] = useState(() => getCachedCommunityQuotes());
  const [loading, setLoading] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false
  );

  const [composeOpen, setComposeOpen] = useState(false);
  const [postCat, setPostCat] = useState('diary');
  const [postText, setPostText] = useState('');
  const [posting, setPosting] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [editCat, setEditCat] = useState('diary');
  const [editText, setEditText] = useState('');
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

  const loadQuotes = async (force = false) => {
    if (!configured || !requireInternet()) return;
    if (!allQuotes.length) setLoading(true);
    try {
      const list = await fetchCommunityQuotes(force);
      setAllQuotes(list);
    } catch (err) {
      showToast(err?.message || 'Failed to load quotes', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && configured && navigator.onLine !== false) {
      loadQuotes(false);
    }
    if (!open) {
      setMenuOpen(false);
      setEditingId(null);
    }
  }, [open, configured]);

  const filteredQuotes = useMemo(() => {
    return allQuotes.filter((q) => {
      if (category !== 'all' && q.category !== category) return false;
      if (onlyMine && (!user || q.authorUid !== user.uid)) return false;
      return true;
    });
  }, [allQuotes, category, onlyMine, user]);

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
        setComposeOpen(false);
        setEditingId(null);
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
      showToast('Sign in to post quotes', 'info');
      setMenuOpen(true);
      return;
    }
    setComposeOpen((v) => !v);
  };

  const handlePostQuote = async () => {
    if (!requireInternet()) return;
    if (!user) {
      showToast('Sign in to post quotes', 'info');
      return;
    }
    const clean = postText.trim();
    if (!clean) {
      showToast('Write a quote first', 'error');
      return;
    }
    setPosting(true);
    try {
      const created = await createCommunityQuote({
        text: clean,
        category: postCat,
        authorUid: user.uid,
        authorName: user.name,
        authorPhoto: user.photo
      });
      if (created) {
        setAllQuotes((prev) => [created, ...prev]);
      }
      showToast('Quote posted', 'success');
      setPostText('');
      setComposeOpen(false);
    } catch (err) {
      showToast(err?.message || 'Post failed', 'error');
    } finally {
      setPosting(false);
    }
  };

  const handleStartEdit = (q) => {
    setEditingId(q.id);
    setEditCat(q.category || 'diary');
    setEditText(q.text || '');
  };

  const handleSaveEdit = async (q) => {
    if (!requireInternet()) return;
    const clean = editText.trim();
    if (!clean) {
      showToast('Quote cannot be empty', 'error');
      return;
    }
    setSavingEdit(true);
    try {
      const updated = await updateCommunityQuote(q.id, {
        text: clean,
        category: editCat
      });
      setAllQuotes((prev) =>
        prev.map((item) => (item.id === q.id ? { ...item, ...updated } : item))
      );
      setEditingId(null);
      showToast('Quote updated', 'success');
    } catch (err) {
      showToast(err?.message || 'Update failed', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleLike = async (q) => {
    if (!requireInternet()) return;
    if (!user) {
      showToast('Sign in to like quotes', 'info');
      return;
    }
    const likedList = Array.isArray(q.likedBy) ? q.likedBy : [];
    const isLiked = likedList.includes(user.uid);

    setAllQuotes((prev) =>
      prev.map((x) => {
        if (x.id !== q.id) return x;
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
      await toggleQuoteLike(q.id, user.uid, isLiked);
    } catch {
      loadQuotes(true);
    }
  };

  const handleCopy = async (q) => {
    try {
      await navigator.clipboard?.writeText(q.text);
      showToast('Quote copied', 'success');
    } catch {}
  };

  const handleShare = async (q) => {
    try {
      if (navigator.share) {
        await navigator.share({ title: "Adnan's Diary Quote", text: q.text });
        return;
      }
      await navigator.clipboard?.writeText(q.text);
      showToast('Copied for sharing', 'success');
    } catch {}
  };

  const handleDelete = async (q) => {
    if (!requireInternet()) return;
    try {
      await deleteCommunityQuote(q.id);
      setAllQuotes((prev) => prev.filter((x) => x.id !== q.id));
      if (editingId === q.id) setEditingId(null);
      showToast('Quote deleted', 'info');
    } catch {
      showToast('Delete failed', 'error');
    }
  };

  return (
    <div className="onl-overlay">
      <div className="onl-header">
        <div className="onl-left">
          <button type="button" className="onl-back-btn" onClick={onClose} title="Back">
            <ArrowLeft size={16} />
          </button>
          <div className="onl-title">
            <span>Quotes</span>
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
            title="Post Quote"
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
                      {user ? user.email : 'Sign in to post & like'}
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
                    <span>My Quotes</span>
                  </button>
                )}

                <button
                  type="button"
                  className="onl-drop-item"
                  onClick={() => {
                    setMenuOpen(false);
                    loadQuotes(true);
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
        {QUOTE_CATS.map((c) => (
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
            Firebase is not configured yet in src/online/firebaseConfig.js.
          </div>
        )}

        {composeOpen && user && (
          <div className="onl-compose">
            <div className="scroll-row" style={{ marginBottom: 6 }}>
              {POST_CATS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`px-toggle-pill ${postCat === c.id ? 'on' : ''}`}
                  onClick={() => setPostCat(c.id)}
                >
                  {c.label}
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              className="modal-textarea"
              style={{ marginTop: 4, marginBottom: 8, fontSize: 13 }}
              value={postText}
              onChange={(e) => setPostText(e.target.value)}
              placeholder="Write your quote..."
            />
            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={() => setComposeOpen(false)}>Cancel</button>
              <button
                type="button"
                className="btn-primary"
                style={{ background: '#0284c7' }}
                disabled={posting}
                onClick={handlePostQuote}
              >
                {posting ? 'Posting...' : 'Post'}
              </button>
            </div>
          </div>
        )}

        {configured && loading && filteredQuotes.length === 0 && (
          <div className="onl-feed">
            {[1, 2, 3].map((n) => (
              <div key={n} className="onl-skel-card" style={{ padding: 12 }}>
                <div className="onl-skel-line" style={{ width: '40%' }}><div className="theme-shimmer" /></div>
                <div className="onl-skel-line" style={{ width: '92%', height: 16 }}><div className="theme-shimmer" /></div>
                <div className="onl-skel-line" style={{ width: '72%', height: 16 }}><div className="theme-shimmer" /></div>
              </div>
            ))}
          </div>
        )}

        {configured && !loading && filteredQuotes.length === 0 && (
          <div className="onl-empty">
            {!isOnline ? 'Wi-Fi বা মোবাইল ডাটা চালু করে Refresh করুন।' : 'No quotes found in this category.'}
          </div>
        )}

        {configured && filteredQuotes.length > 0 && (
          <div className="onl-feed">
            {filteredQuotes.map((q) => {
              const isLiked = Boolean(user && Array.isArray(q.likedBy) && q.likedBy.includes(user.uid));
              const canManage = Boolean(user && (user.uid === q.authorUid || isAdmin));
              const isEditing = editingId === q.id;

              return (
                <div key={q.id} className="onl-quote-card">
                  <div className="onl-author">
                    {q.authorPhoto ? (
                      <img src={q.authorPhoto} alt="" className="onl-avatar" style={{ width: 20, height: 20 }} referrerPolicy="no-referrer" />
                    ) : (
                      <span className="onl-avatar" style={{ width: 20, height: 20, fontSize: 9 }}>
                        {(q.authorName || 'C')[0]}
                      </span>
                    )}
                    <span className="onl-author-name" style={{ color: '#cbd5e1', fontWeight: 600 }}>
                      {q.authorName || 'Creator'}
                    </span>
                    <span style={{ fontSize: 10, color: '#64748b', textTransform: 'capitalize' }}>
                      {q.category}
                    </span>
                    {canManage && !isEditing && (
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          type="button"
                          className="onl-act-btn"
                          style={{ color: '#7dd3fc', padding: '3px 6px' }}
                          onClick={() => handleStartEdit(q)}
                          title="Edit"
                        >
                          <Edit3 size={11} />
                        </button>
                        <button
                          type="button"
                          className="onl-act-btn"
                          style={{ color: '#fda4af', padding: '3px 6px' }}
                          onClick={() => handleDelete(q)}
                          title="Delete"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    )}
                  </div>

                  {isEditing ? (
                    <div>
                      <div className="scroll-row" style={{ marginBottom: 6 }}>
                        {POST_CATS.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            className={`px-toggle-pill ${editCat === c.id ? 'on' : ''}`}
                            style={{ padding: '3px 8px', fontSize: 10 }}
                            onClick={() => setEditCat(c.id)}
                          >
                            {c.label}
                          </button>
                        ))}
                      </div>
                      <textarea
                        rows={3}
                        className="modal-textarea"
                        style={{ marginTop: 2, marginBottom: 8, fontSize: 13 }}
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                      />
                      <div className="modal-actions">
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={savingEdit}
                          onClick={() => setEditingId(null)}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="btn-primary"
                          style={{ background: '#0284c7' }}
                          disabled={savingEdit}
                          onClick={() => handleSaveEdit(q)}
                        >
                          {savingEdit ? 'Saving...' : 'Save'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="onl-quote-text">{q.text}</div>

                      <div className="onl-actions">
                        <div style={{ display: 'flex', gap: 5 }}>
                          <button
                            type="button"
                            className={`onl-act-btn ${isLiked ? 'liked' : ''}`}
                            onClick={() => handleLike(q)}
                          >
                            <Heart size={12} fill={isLiked ? 'currentColor' : 'none'} />
                            <span>{q.likesCount || 0}</span>
                          </button>

                          <button type="button" className="onl-act-btn" onClick={() => handleCopy(q)}>
                            <Copy size={12} /> Copy
                          </button>

                          <button type="button" className="onl-act-btn" onClick={() => handleShare(q)}>
                            <Share2 size={12} /> Share
                          </button>
                        </div>

                        <button
                          type="button"
                          className="onl-act-btn dl"
                          onClick={() => onUseQuote?.(q.text)}
                        >
                          <Check size={12} /> Use
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
