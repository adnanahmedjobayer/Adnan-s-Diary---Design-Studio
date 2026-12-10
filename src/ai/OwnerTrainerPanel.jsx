import React, { useRef, useState } from 'react';
import {
  applyOwnerDatasetFromRemote,
  deleteOwnerSampleAt,
  exportTrainingDatasetJson,
  getCriticStats,
  getOwnerDatasetPayload,
  importTrainingDatasetJson,
  listOwnerSamplesSummary,
  loadCustomSamples,
  resetNeuralTraining,
  trainNeuralWithCurrentDesign,
  undoLastNeuralSample
} from './neuralEngine';
import { loadOwnerDbFromFirebase, saveOwnerDbToFirebase } from './firebaseAiSync';
import { analyzeCanvasVision } from './visionAnalyzer';
import { isFirebaseReady } from '../online/firebaseConfig';

const OWNER_UNLOCK_KEY = 'adnans_owner_trainer_v1';
const OWNER_PIN = '2580';

export function useOwnerTrainerGate() {
  const [unlocked, setUnlocked] = useState(() => {
    try {
      return localStorage.getItem(OWNER_UNLOCK_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [showPinPrompt, setShowPinPrompt] = useState(false);
  const tapRef = useRef({ count: 0, lastAt: 0 });

  const handleSecretTap = () => {
    if (unlocked) return;
    const now = Date.now();
    if (now - tapRef.current.lastAt > 1800) {
      tapRef.current.count = 0;
    }
    tapRef.current.lastAt = now;
    tapRef.current.count += 1;

    if (tapRef.current.count >= 5) {
      tapRef.current.count = 0;
      setShowPinPrompt(true);
    }
  };

  const submitPin = (pinInput) => {
    if (String(pinInput).trim() === OWNER_PIN) {
      try {
        localStorage.setItem(OWNER_UNLOCK_KEY, '1');
      } catch {}
      setUnlocked(true);
      setShowPinPrompt(false);
      return true;
    }
    return false;
  };

  const lockOwnerMode = () => {
    try {
      localStorage.removeItem(OWNER_UNLOCK_KEY);
    } catch {}
    setUnlocked(false);
    setShowPinPrompt(false);
  };

  return {
    isOwnerUnlocked: unlocked,
    showPinPrompt,
    setShowPinPrompt,
    handleSecretTap,
    submitPin,
    lockOwnerMode
  };
}

export default function OwnerTrainerPanel({
  gate,
  nnContext,
  bgConfig,
  canvasSize,
  layers = [],
  onTrained,
  onStartReviewLoop
}) {
  const [pin, setPin] = useState('');
  const [pinErr, setPinErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [count, setCount] = useState(() => loadCustomSamples().length);
  const [criticInfo, setCriticInfo] = useState(() => getCriticStats());
  const [showEditList, setShowEditList] = useState(false);
  const [sampleItems, setSampleItems] = useState([]);
  const fileInputRef = useRef(null);

  if (!gate) return null;

  if (!gate.isOwnerUnlocked) {
    if (!gate.showPinPrompt) return null;

    return (
      <div
        style={{
          marginTop: 10,
          padding: 10,
          borderRadius: 10,
          background: 'rgba(15, 23, 42, 0.92)',
          border: '1px solid rgba(148, 163, 184, 0.25)'
        }}
      >
        <div style={{ fontSize: 12, color: '#cbd5e1', marginBottom: 6 }}>
          Enter Owner PIN:
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            type="password"
            value={pin}
            onChange={(e) => {
              setPin(e.target.value);
              setPinErr('');
            }}
            placeholder="PIN"
            style={{
              flex: 1,
              padding: '6px 10px',
              borderRadius: 8,
              border: '1px solid #334155',
              background: '#0f172a',
              color: '#f8fafc',
              fontSize: 13
            }}
          />
          <button
            type="button"
            onClick={() => {
              const ok = gate.submitPin(pin);
              if (!ok) setPinErr('Invalid PIN');
              else setPin('');
            }}
            style={{
              padding: '6px 12px',
              borderRadius: 8,
              border: 'none',
              background: '#6366f1',
              color: '#fff',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            Unlock
          </button>
          <button
            type="button"
            onClick={() => gate.setShowPinPrompt(false)}
            style={{
              padding: '6px 10px',
              borderRadius: 8,
              border: '1px solid #334155',
              background: 'transparent',
              color: '#94a3b8',
              fontSize: 12,
              cursor: 'pointer'
            }}
          >
            Cancel
          </button>
        </div>
        {pinErr ? (
          <div style={{ fontSize: 11, color: '#f87171', marginTop: 4 }}>{pinErr}</div>
        ) : null}
      </div>
    );
  }

  const refreshSummaries = () => {
    setCount(loadCustomSamples().length);
    setCriticInfo(getCriticStats());
    if (showEditList) {
      setSampleItems(listOwnerSamplesSummary());
    }
  };

  const handleTrain = async () => {
    setBusy(true);
    setStatus('Analyzing canvas & training...');
    try {
      const liveBg = bgConfig || nnContext?.bgConfig;
      const liveVision = liveBg
        ? await analyzeCanvasVision(liveBg, canvasSize || { width: 1080, height: 1080 }, layers)
        : nnContext?.vision;

      if (!liveVision) {
        setStatus('Canvas analysis failed');
        setBusy(false);
        return;
      }

      const res = await trainNeuralWithCurrentDesign({
        vision: liveVision,
        layers,
        bgConfig: liveBg
      });
      refreshSummaries();
      setStatus(`Trained! Total: ${res.totalTrained} (loss: ${res.loss})`);
      if (onTrained) onTrained(res);
    } catch (e) {
      setStatus(e?.message || 'Training failed');
    } finally {
      setBusy(false);
    }
  };

  const handleUndo = async () => {
    if (!count) return;
    setBusy(true);
    try {
      const res = await undoLastNeuralSample();
      refreshSummaries();
      setStatus(`Removed last sample (Total: ${res.totalTrained})`);
      if (onTrained) onTrained(res);
    } catch {
      setStatus('Undo failed');
    } finally {
      setBusy(false);
    }
  };

  const handleFirebaseLoad = async () => {
    setBusy(true);
    setStatus('Loading AI database from Firebase...');
    try {
      const remoteData = await loadOwnerDbFromFirebase();
      const res = await applyOwnerDatasetFromRemote(remoteData);
      setCount(res.totalTrained);
      setCriticInfo(res.criticStats || getCriticStats());
      if (showEditList) setSampleItems(listOwnerSamplesSummary());
      setStatus(`Loaded ${res.totalTrained} samples from Firebase!`);
      if (onTrained) onTrained(res);
    } catch (e) {
      setStatus(e?.message || 'Firebase load failed');
    } finally {
      setBusy(false);
    }
  };

  const handleFirebaseSave = async () => {
    setBusy(true);
    setStatus('Updating AI database on Firebase...');
    try {
      const payload = getOwnerDatasetPayload();
      const res = await saveOwnerDbToFirebase(payload);
      setStatus(`Firebase updated! (${res.count} samples)`);
    } catch (e) {
      setStatus(e?.message || 'Firebase update failed (Sign in via Community if needed)');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleEdit = () => {
    const next = !showEditList;
    setShowEditList(next);
    if (next) {
      setSampleItems(listOwnerSamplesSummary());
    }
  };

  const handleDeleteSample = async (idx) => {
    setBusy(true);
    try {
      const res = await deleteOwnerSampleAt(idx);
      setCount(res.totalTrained);
      setCriticInfo(res.criticStats || getCriticStats());
      setSampleItems(listOwnerSamplesSummary());
      setStatus(`Sample #${idx + 1} deleted`);
      if (onTrained) onTrained(res);
    } catch {
      setStatus('Delete failed');
    } finally {
      setBusy(false);
    }
  };

  const handleExportDataset = () => {
    const n = exportTrainingDatasetJson();
    setStatus(`Exported ${n} samples to JSON`);
  };

  const handleImportDataset = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const text = await file.text();
      const res = await importTrainingDatasetJson(text);
      refreshSummaries();
      setStatus(`Loaded & trained ${res.totalTrained} samples`);
      if (onTrained) onTrained(res);
    } catch (err) {
      setStatus(err?.message || 'Import failed');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleReset = async () => {
    setBusy(true);
    try {
      await resetNeuralTraining();
      setCount(0);
      setCriticInfo({ total: 0, likes: 0, dislikes: 0 });
      setSampleItems([]);
      setStatus('Actor & Critic models reset');
      if (onTrained) onTrained({ reset: true });
    } catch {
      setStatus('Reset failed');
    } finally {
      setBusy(false);
    }
  };

  const fbReady = isFirebaseReady();

  return (
    <div
      style={{
        marginTop: 12,
        padding: 12,
        borderRadius: 12,
        background: 'rgba(30, 41, 59, 0.85)',
        border: '1px dashed rgba(129, 140, 248, 0.5)'
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 8
        }}
      >
        <span style={{ fontSize: 12, fontWeight: 700, color: '#a5b4fc' }}>
          Owner AI v13 (Trained: {count} • +{criticInfo.likes}/-{criticInfo.dislikes})
        </span>
        <button
          type="button"
          onClick={gate.lockOwnerMode}
          style={{
            background: 'transparent',
            border: 'none',
            color: '#94a3b8',
            fontSize: 11,
            cursor: 'pointer'
          }}
        >
          Hide
        </button>
      </div>

      {onStartReviewLoop && (
        <button
          type="button"
          disabled={busy}
          onClick={onStartReviewLoop}
          style={{
            width: '100%',
            padding: '9px 10px',
            marginBottom: 8,
            borderRadius: 9,
            border: 'none',
            background: 'linear-gradient(90deg, #0ea5e9, #6366f1)',
            color: '#fff',
            fontSize: 12,
            fontWeight: 700,
            cursor: 'pointer'
          }}
        >
          Start AI Review Loop
        </button>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <button
          type="button"
          disabled={busy}
          onClick={handleTrain}
          style={{
            flex: 1,
            minWidth: 135,
            padding: '8px 10px',
            borderRadius: 8,
            border: 'none',
            background: '#4f46e5',
            color: '#fff',
            fontSize: 12,
            fontWeight: 600,
            cursor: 'pointer'
          }}
        >
          + Train Current Design
        </button>

        <button
          type="button"
          disabled={busy || count === 0}
          onClick={handleUndo}
          style={{
            padding: '8px 10px',
            borderRadius: 8,
            border: '1px solid #475569',
            background: '#0f172a',
            color: '#fbbf24',
            fontSize: 12,
            cursor: 'pointer'
          }}
        >
          Undo Last
        </button>

        <button
          type="button"
          disabled={busy || count === 0}
          onClick={handleExportDataset}
          style={{
            padding: '6px 9px',
            borderRadius: 8,
            border: '1px solid #334155',
            background: 'transparent',
            color: '#94a3b8',
            fontSize: 11,
            cursor: 'pointer'
          }}
        >
          Save JSON
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => fileInputRef.current?.click()}
          style={{
            padding: '6px 9px',
            borderRadius: 8,
            border: '1px solid #334155',
            background: 'transparent',
            color: '#94a3b8',
            fontSize: 11,
            cursor: 'pointer'
          }}
        >
          Load JSON
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={handleReset}
          style={{
            padding: '6px 9px',
            borderRadius: 8,
            border: '1px solid rgba(248, 113, 113, 0.4)',
            background: 'transparent',
            color: '#fca5a5',
            fontSize: 11,
            cursor: 'pointer'
          }}
        >
          Reset
        </button>
      </div>

      <div
        style={{
          marginTop: 10,
          paddingTop: 8,
          borderTop: '1px solid rgba(148, 163, 184, 0.2)'
        }}
      >
        <div style={{ fontSize: 11, color: '#93c5fd', fontWeight: 600, marginBottom: 6 }}>
          Firebase AI Database
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            disabled={busy || !fbReady}
            onClick={handleFirebaseLoad}
            style={{
              flex: 1,
              padding: '6px 8px',
              borderRadius: 7,
              border: '1px solid #0284c7',
              background: 'rgba(2, 132, 199, 0.2)',
              color: '#bae6fd',
              fontSize: 11,
              fontWeight: 600,
              cursor: 'pointer',
              opacity: fbReady ? 1 : 0.45
            }}
          >
            Load DB
          </button>
          <button
            type="button"
            disabled={busy || !fbReady}
            onClick={handleFirebaseSave}
            style={{
              flex: 1,
              padding: '6px 8px',
              borderRadius: 7,
              border: 'none',
              background: '#0284c7',
              color: '#fff',
              fontSize: 11,
              fontWeight: 600,
              cursor: 'pointer',
              opacity: fbReady ? 1 : 0.45
            }}
          >
            Update DB
          </button>
          <button
            type="button"
            disabled={busy || count === 0}
            onClick={handleToggleEdit}
            style={{
              padding: '6px 9px',
              borderRadius: 7,
              border: '1px solid #475569',
              background: showEditList ? '#334155' : 'transparent',
              color: '#e2e8f0',
              fontSize: 11,
              cursor: 'pointer'
            }}
          >
            {showEditList ? 'Close' : 'Edit'}
          </button>
        </div>

        {showEditList && (
          <div
            style={{
              marginTop: 7,
              maxHeight: 130,
              overflowY: 'auto',
              background: '#0f172a',
              borderRadius: 8,
              padding: 6,
              border: '1px solid #334155'
            }}
          >
            {sampleItems.length === 0 ? (
              <div style={{ fontSize: 10, color: '#94a3b8', textAlign: 'center' }}>
                No samples saved
              </div>
            ) : (
              sampleItems.map((item) => (
                <div
                  key={`${item.index}-${item.at}`}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: 10,
                    color: '#cbd5e1',
                    padding: '3px 4px',
                    borderBottom: '1px solid rgba(51,65,85,0.5)'
                  }}
                >
                  <span>{item.summary}</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDeleteSample(item.index)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: '#f87171',
                      fontSize: 10,
                      cursor: 'pointer'
                    }}
                  >
                    Delete
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        onChange={handleImportDataset}
      />

      {status ? (
        <div style={{ marginTop: 6, fontSize: 11, color: '#cbd5e1' }}>{status}</div>
      ) : null}
    </div>
  );
}
