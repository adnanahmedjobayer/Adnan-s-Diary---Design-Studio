import React, { useEffect, useState } from 'react';
import {
  Check, Copy, Heart, LogIn, LogOut, Plus, Quote, Share2, Trash2, X
} from 'lucide-react';
import { isFirebaseReady } from './firebaseConfig';
import {
  createCommunityQuote,
  deleteCommunityQuote,
  fetchCommunityQuotes,
  signInWithGoogle,
  signOutGoogle,
  toggleQuoteLike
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
  const [quotes, setQuotes] = useState([]);
  const [loading, setLoading] = useState(false);

  const [composeOpen, setComposeOpen] = useState(false);
  const [postCat, setPostCat] = useState('diary');
  const [postText, setPostText] = useState('');
  const [posting, setPosting] = useState(false);

  const configured = isFirebaseReady();

  const loadQuotes = async (cat = category) => {
    if (!configured) return;
    setLoading(true);
    try {
      const list = await fetchCommunityQuotes(cat);
      setQuotes(list);
    } catch (err) {
      showToast(err?.message || 'Failed to load quotes', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && configured) {
      loadQuotes(category);
    }
  }, [open, category, configured]);

  if (!open) return null;

  const handleAuthClick = async () => {
    if (!configured) {
      showToast('Add Firebase config first', 'error');
      return;
    }
    try {
      if (user) {
        await signOutGoogle();
        showToast('Signed out', 'info');
      } else {
        await signInWithGoogle();
      }
    } catch (err) {
      showToast(err?.message || 'Sign in failed', 'error');
    }
  };

  const handlePostQuote = async () => {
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
      await createCommunityQuote({
        text: clean,
        category: postCat,
        authorUid: user.uid,
        authorName: user.name,
        authorPhoto: user.photo
      });
      showToast('Quote posted', 'success');
      setPostText('');
      setComposeOpen(false);
      await loadQuotes(category);
    } catch (err) {
      showToast(err?.message || 'Post failed', 'error');
    } finally {
      setPosting(false);
    }
  };

  const handleLike = async (q) => {
    if (!user) {
      showToast('Sign in to like quotes', 'info');
      return;
    }
    const likedList = Array.isArray(q.likedBy) ? q.likedBy : [];
    const isLiked = likedList.includes(user.uid);

    setQuotes((prev) =>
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
      loadQuotes(category);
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
    try {
      await deleteCommunityQuote(q.id);
      setQuotes((prev) => prev.filter((x) => x.id !== q.id));
      showToast('Quote deleted', 'info');
    } catch {
      showToast('Delete failed', 'error');
    }
  };

  return (
    <div className="onl-overlay">
      <div className="onl-header">
        <div className="onl-title">
          <Quote size={17} color="#38bdf8" />
          <span>Quotes</span>
        </div>

        <div className="onl-auth-bar">
          {user ? (
            <>
              <div className="onl-user-pill">
                {user.photo ? (
                  <img src={user.photo} alt="" className="onl-avatar" referrerPolicy="no-referrer" />
                ) : (
                  <span className="onl-avatar">{(user.name || 'U')[0]}</span>
                )}
                <span className="onl-user-name">{user.name}</span>
              </div>

              <button
                type="button"
                className="onl-pill-btn primary"
                onClick={() => setComposeOpen((v) => !v)}
              >
                <Plus size={13} /> Post
              </button>

              <button
                type="button"
                className="onl-pill-btn"
                onClick={handleAuthClick}
                title="Sign Out"
              >
                <LogOut size={13} />
              </button>
            </>
          ) : (
            <button type="button" className="onl-pill-btn primary" onClick={handleAuthClick}>
              <LogIn size={13} /> Sign In
            </button>
          )}

          <button type="button" className="layer-close-btn" onClick={onClose}>
            <X size={15} />
          </button>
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

        {configured && loading && (
          <div className="onl-empty">Loading quotes...</div>
        )}

        {configured && !loading && quotes.length === 0 && (
          <div className="onl-empty">No quotes found in this category.</div>
        )}

        {configured && !loading && quotes.length > 0 && (
          <div className="onl-feed">
            {quotes.map((q) => {
              const isLiked = Boolean(user && Array.isArray(q.likedBy) && q.likedBy.includes(user.uid));
              const isOwner = Boolean(user && user.uid === q.authorUid);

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
                    {isOwner && (
                      <button
                        type="button"
                        className="onl-act-btn"
                        style={{ color: '#fda4af', padding: '3px 6px' }}
                        onClick={() => handleDelete(q)}
                        title="Delete"
                      >
                        <Trash2 size={11} />
                      </button>
                    )}
                  </div>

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
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
