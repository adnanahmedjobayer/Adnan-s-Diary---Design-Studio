import React, { Component, Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import './App.css';
import TopBar from './components/TopBar';
import CanvasArea from './components/CanvasArea';
import MiddleStrip from './components/MiddleStrip';
import BottomNav from './components/BottomNav';
import { getLibraryFonts, registerLibraryFonts } from './library/fonts/loadFonts';
import { registerAllUserFonts, saveUserFont, saveUserImageAsset } from './utils/userLibrary';
import {
  canShowNativeInstall,
  checkLiveVersionUpdate,
  consumeSharedInboxMedia,
  isIosBrowser,
  markInstallPopupDismissed,
  sendLocalBrowserNotif,
  shouldAutoShowInstallPopup,
  subscribeAppUpdate,
  subscribeInstallReady,
  subscribeOfflineProgress,
  triggerManualOfflineSync,
  triggerPwaInstall
} from './utils/pwa';
import { saveAutoProject, loadAutoProject, clearAutoProject } from './utils/autoSave';
import { dataUrlToBlobUrl, revokeUnusedBlobUrls, showToast, subscribeToast } from './utils/mediaCache';
import {
  deleteProjectDraft,
  getAllDrafts,
  saveProjectDraft,
  subscribeDrafts
} from './utils/projectDrafts';
import { registerCanvasSampler } from './color/colorPalette';
import {
  DEFAULT_WATERMARK,
  loadWatermarkConfig,
  saveWatermarkConfig
} from './utils/watermark';

const LayerDrawer = lazy(() => import('./components/LayerDrawer'));
const ExportModal = lazy(() => import('./components/ExportModal'));
const FullscreenModal = lazy(() => import('./components/FullscreenModal'));
const BgCropModal = lazy(() => import('./components/panels/BgCropModal'));
const DraftsModal = lazy(() => import('./components/panels/DraftsModal'));
const CommunityModal = lazy(() => import('./online/CommunityModal'));
const QuotesModal = lazy(() => import('./online/QuotesModal'));
const InlineShapeStudio = lazy(() => import('./shapes/build/InlineShapeStudio'));
const WatermarkModal = lazy(() => import('./components/panels/WatermarkModal'));
const ImageEraserModal = lazy(() => import('./components/panels/ImageEraserModal'));
const NotificationsModal = lazy(() => import('./components/NotificationsModal'));

const USER_SHAPES_KEY = 'adnans_user_custom_shapes_v1';
const LAST_SEEN_NOTIF_KEY = 'adnans_last_seen_notif_v1';
const OFFLINE_MSG = 'অনলাইনের এই ফিচারটি ব্যবহার করতে Wi-Fi বা মোবাইল ডাটা চালু করুন';
const uid = () => Math.random().toString(36).slice(2, 9);

const TEXT_STYLE_KEYS = [
  'font', 'fontSize', 'colorMode', 'color', 'gradCss', 'gradStops',
  'gradColor1', 'gradColor2', 'gradAngle', 'isBold', 'isItalic', 'isUnderline',
  'letterSpacing', 'lineHeight', 'align', 'paddingX', 'paddingY',
  'textBgEnabled', 'textBgColor', 'textBgRadius',
  'strokeEnabled', 'strokeColor', 'strokeWidth',
  'shadow', 'shadowColor', 'shadowBlur', 'shadowX', 'shadowY',
  'embossEnabled', 'embossIntensity', 'text3dEnabled', 'color3d', 'depth3d',
  'shadow3dEnabled', 'shadow3dY', 'shadow3dOpacity', 'shadow3dBlur',
  'reflectionEnabled', 'reflectionOffset', 'reflectionOpacity', 'opacity'
];

const OBJECT_SHARED_STYLE_KEYS = [
  'opacity', 'strokeEnabled', 'strokeColor', 'strokeWidth',
  'shadow', 'shadowColor', 'shadowBlur', 'shadowX', 'shadowY',
  'embossEnabled', 'brightness', 'contrast', 'saturate', 'hueRotate', 'blur',
  'text3dEnabled', 'color3d', 'depth3d',
  'shadow3dEnabled', 'shadow3dY', 'shadow3dOpacity', 'shadow3dBlur',
  'reflectionEnabled', 'reflectionOffset', 'reflectionOpacity'
];

const SHAPE_ONLY_STYLE_KEYS = ['color', 'strokeDash', 'shapeFillOff'];
const MEDIA_ONLY_STYLE_KEYS = ['colorizeEnabled', 'colorizeColor', 'colorizeIntensity', 'moodFilter', 'borderRadius'];

const getDefaultFont = () => getLibraryFonts()[0]?.name || 'sans-serif';
const DEFAULT_CANVAS_SIZE = { width: 1080, height: 1080 };

const shallowObjEqual = (a, b) => {
  if (a === b) return true;
  if (!a || !b) return false;
  const keysA = Object.keys(a), keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) if (a[k] !== b[k]) return false;
  return true;
};

const cloneSnap = (bg, lys, cs) => ({
  bgConfig: { ...bg },
  layers: lys.map((l) => (l.customShape ? { ...l, customShape: { ...l.customShape } } : { ...l })),
  canvasSize: { ...(cs || DEFAULT_CANVAS_SIZE) }
});

const snapsEqual = (a, b) => {
  if (a === b) return true;
  if (!a || !b) return false;
  if (!shallowObjEqual(a.canvasSize, b.canvasSize) || !shallowObjEqual(a.bgConfig, b.bgConfig)) return false;
  if (a.layers.length !== b.layers.length) return false;
  for (let i = 0; i < a.layers.length; i++) {
    const la = a.layers[i], lb = b.layers[i];
    if (la === lb) continue;
    const keysA = Object.keys(la), keysB = Object.keys(lb);
    if (keysA.length !== keysB.length) return false;
    for (const k of keysA) {
      if (k === 'customShape') {
        if (!shallowObjEqual(la.customShape, lb.customShape)) return false;
      } else if (la[k] !== lb[k]) return false;
    }
  }
  return true;
};

const hydrateProjectForLiveState = (bg, lys = []) => {
  const nextBg = { ...(bg || INITIAL_BG) };
  const origBgImg = nextBg.imageSrc;
  if (nextBg.imageSrc) nextBg.imageSrc = dataUrlToBlobUrl(nextBg.imageSrc);
  if (nextBg.rawImageSrc) {
    nextBg.rawImageSrc =
      nextBg.rawImageSrc === origBgImg
        ? nextBg.imageSrc
        : dataUrlToBlobUrl(nextBg.rawImageSrc);
  }
  const nextLayers = (lys || []).map((l) => {
    const copy = l.customShape ? { ...l, customShape: { ...l.customShape } } : { ...l };
    const origSrc = copy.src;
    if (copy.src) copy.src = dataUrlToBlobUrl(copy.src);
    if (copy.rawSrc) copy.rawSrc = copy.rawSrc === origSrc ? copy.src : dataUrlToBlobUrl(copy.rawSrc);
    if (copy.textureSrc) copy.textureSrc = dataUrlToBlobUrl(copy.textureSrc);
    if (copy.maskImageSrc) copy.maskImageSrc = dataUrlToBlobUrl(copy.maskImageSrc);
    return copy;
  });
  return { bg: nextBg, layers: nextLayers };
};

const collectBlobUrlsFromSnap = (set, bg, lys) => {
  if (bg?.imageSrc && String(bg.imageSrc).startsWith('blob:')) set.add(bg.imageSrc);
  if (bg?.rawImageSrc && String(bg.rawImageSrc).startsWith('blob:')) set.add(bg.rawImageSrc);
  for (const l of lys || []) {
    if (l.src && String(l.src).startsWith('blob:')) set.add(l.src);
    if (l.rawSrc && String(l.rawSrc).startsWith('blob:')) set.add(l.rawSrc);
    if (l.textureSrc && String(l.textureSrc).startsWith('blob:')) set.add(l.textureSrc);
    if (l.maskImageSrc && String(l.maskImageSrc).startsWith('blob:')) set.add(l.maskImageSrc);
  }
};

const INITIAL_BG = {
  id: 'default-bg',
  transparent: false,
  useImage: false,
  gradient: 'linear-gradient(135deg, #1e1b2e 0%, #2d1f3d 100%)',
  overlayGradient: 'radial-gradient(circle, rgba(0,0,0,0.15) 30%, rgba(10,10,18,0.82) 100%)',
  brightness: 100,
  contrast: 100
};

const INITIAL_LAYERS = [
  {
    id: 'l1',
    type: 'text',
    text: 'Start a new design...',
    font: getDefaultFont(),
    fontSize: 22,
    color: '#f8fafc',
    x: 50,
    y: 50,
    width: null,
    shadow: true,
    z: 10
  }
];

function ModalLoadingFallback() {
  return (
    <div className="modal-backdrop" style={{ zIndex: 250 }}>
      <div
        style={{
          color: '#e2e8f0',
          fontSize: 12,
          fontWeight: 700,
          background: '#1e293b',
          padding: '8px 16px',
          borderRadius: 999,
          border: '1px solid rgba(255, 255, 255, 0.14)'
        }}
      >
        Loading...
      </div>
    </div>
  );
}

class OnlineModalBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch() {
    this.props.onFail?.();
  }
  componentDidUpdate(prevProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }
  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

export default function App() {
  const canvasRef = useRef(null);
  const galleryInputRef = useRef(null);
  const adpInputRef = useRef(null);
  const backupInputRef = useRef(null);

  const [defaultThemes, setDefaultThemes] = useState([]);
  const [activeTab, setActiveTab] = useState(0);
  const [canvasSize, setCanvasSize] = useState(DEFAULT_CANVAS_SIZE);
  const [bgConfig, setBgConfig] = useState(INITIAL_BG);
  const [layers, setLayers] = useState(INITIAL_LAYERS);
  const [selectedId, setSelectedId] = useState('l1');
  const [groupIds, setGroupIds] = useState([]);
  const [copiedStyle, setCopiedStyle] = useState(null);
  const [history, setHistory] = useState([]);
  const [future, setFuture] = useState([]);
  const [hasPendingHistory, setHasPendingHistory] = useState(false);
  const [gridOn, setGridOn] = useState(false);
  const [magnetOn, setMagnetOn] = useState(true);
  const [zoomMode, setZoomMode] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [editModal, setEditModal] = useState(false);
  const [editValue, setEditValue] = useState('');
  const [layersModal, setLayersModal] = useState(false);
  const [drawMode, setDrawMode] = useState(false);
  const [cropModalOpen, setCropModalOpen] = useState(false);
  const [layerCropSrc, setLayerCropSrc] = useState(null);
  const [layerEraserTarget, setLayerEraserTarget] = useState(null);
  const [shapeBuilderOpen, setShapeBuilderOpen] = useState(false);
  const [userCustomShapes, setUserCustomShapes] = useState(() => {
    try {
      const raw = localStorage.getItem(USER_SHAPES_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [confirmDialog, setConfirmDialog] = useState(null);

  const [drafts, setDrafts] = useState([]);
  const draftsRef = useRef([]);
  draftsRef.current = drafts;

  const [draftsModalOpen, setDraftsModalOpen] = useState(false);
  const [draftNameModal, setDraftNameModal] = useState(false);
  const [draftNameValue, setDraftNameValue] = useState('');
  const [activeDraftId, setActiveDraftId] = useState(null);
  const pendingAfterDraftRef = useRef(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [confirmDraftSwitch, setConfirmDraftSwitch] = useState(null);

  const [watermark, setWatermark] = useState(DEFAULT_WATERMARK);
  const [watermarkModalOpen, setWatermarkModalOpen] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [bootSplash, setBootSplash] = useState('show');
  const [offlineSync, setOfflineSync] = useState({ active: false, done: false, percent: 0, label: '', doneCount: 0, total: 0 });
  const [readyNotice, setReadyNotice] = useState(false);
  const [swUpdateAvailable, setSwUpdateAvailable] = useState(false);
  const [canInstall, setCanInstall] = useState(() => canShowNativeInstall());
  const [installPopupOpen, setInstallPopupOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const [onlineUser, setOnlineUser] = useState(null);
  const [communityOpen, setCommunityOpen] = useState(false);
  const [quotesOpen, setQuotesOpen] = useState(false);

  const [notifsOpen, setNotifsOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [notifsLoading, setNotifsLoading] = useState(false);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);

  const [adpNameModal, setAdpNameModal] = useState(null);
  const [adpNameDraft, setAdpNameDraft] = useState('');

  const [exportModal, setExportModal] = useState(false);
  const [exportName, setExportName] = useState('');
  const [exportFormat, setExportFormat] = useState('png');
  const [exportScale, setExportScale] = useState(1);
  const [exportQuality, setExportQuality] = useState(0.92);
  const [exporting, setExporting] = useState(false);

  const [autoSaveEnabled, setAutoSaveEnabled] = useState(() => {
    const savedPref = localStorage.getItem('adnans_autosave_pref');
    return savedPref === null ? true : savedPref === 'true';
  });
  const [autoSaveReady, setAutoSaveReady] = useState(false);
  const [hasAutoSavedWork, setHasAutoSavedWork] = useState(false);
  const [recoveryData, setRecoveryData] = useState(null);
  const [confirmThemeSwitch, setConfirmThemeSwitch] = useState(null);
  const [fullscreenView, setFullscreenView] = useState(false);

  const committedRef = useRef(cloneSnap(INITIAL_BG, INITIAL_LAYERS, DEFAULT_CANVAS_SIZE));
  const skipHistoryRef = useRef(false);
  const pendingHistoryRef = useRef(false);
  const historyTimerRef = useRef(null);
  const latestStateRef = useRef({ bgConfig: INITIAL_BG, layers: INITIAL_LAYERS, canvasSize: DEFAULT_CANVAS_SIZE });
  const historyRef = useRef(history);
  historyRef.current = history;
  const futureRef = useRef(future);
  futureRef.current = future;
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const authInitRef = useRef(false);
  const externalLaunchHandledRef = useRef(false);
  const executeImportAdpRef = useRef(null);

  const pushedDepthRef = useRef(0);
  const ignorePopCountRef = useRef(0);

  const selectedLayer = layers.find((l) => l.id === selectedId) || null;
  const ratio = (canvasSize.width || 1080) / (canvasSize.height || 1080);
  const previewW = ratio >= 1 ? 330 : Math.max(140, Math.round(330 * ratio));
  const previewH = ratio >= 1 ? Math.max(140, Math.round(330 / ratio)) : 330;

  useEffect(() => {
    let timer = null;
    const unsub = subscribeToast((item) => {
      setToast(item);
      clearTimeout(timer);
      timer = setTimeout(() => setToast(null), 2400);
    });
    return () => {
      clearTimeout(timer);
      unsub();
    };
  }, []);

  const isZoomed = zoom > 1 || pan.x !== 0 || pan.y !== 0;

  useEffect(() => {
    try {
      const sc = new URLSearchParams(window.location.search).get('tab');
      if (sc === 'text') setActiveTab(1);
      else if (sc === 'shapes') {
        setActiveTab(2);
        setShapeBuilderOpen(true);
      }
    } catch {}

    registerLibraryFonts();
    registerAllUserFonts();
    loadWatermarkConfig().then(setWatermark);
    getAllDrafts().then(setDrafts);
    const unsubDrafts = subscribeDrafts(() => getAllDrafts().then(setDrafts));

    registerCanvasSampler(async () => {
      const st = latestStateRef.current;
      const r = (st.canvasSize?.width || 1080) / (st.canvasSize?.height || 1080);
      const pw = r >= 1 ? 330 : Math.max(140, Math.round(330 * r));
      const { renderCanvasToElement } = await import('./utils/canvasExporter');
      return renderCanvasToElement({
        canvasSize: st.canvasSize,
        bgConfig: st.bgConfig,
        layers: st.layers,
        liveWidth: canvasRef.current?.clientWidth || pw,
        maxThumbDim: 480
      });
    });

    consumeSharedInboxMedia().then((shared) => {
      if (!shared) return;
      externalLaunchHandledRef.current = true;
      if (window.location.search.includes('shared=')) {
        try { window.history.replaceState({}, '', '/'); } catch {}
      }
      if (shared.imageDataUrl) {
        const newId = uid();
        const blobSrc = dataUrlToBlobUrl(shared.imageDataUrl);
        setLayers((prev) => [
          ...prev,
          { id: newId, type: 'image', label: 'Shared Photo', src: blobSrc, x: 50, y: 50, width: 180, opacity: 1, z: prev.length + 10 }
        ]);
        setSelectedId(newId);
        setActiveTab(2);
        setRecoveryData(null);
        setAutoSaveReady(true);
        showToast('Shared photo added to canvas', 'success');
      } else if (shared.sharedText) {
        const newId = uid();
        setLayers((prev) => [
          ...prev,
          { id: newId, type: 'text', text: shared.sharedText, font: getDefaultFont(), fontSize: 22, color: '#f8fafc', x: 50, y: 50, width: null, shadow: true, z: prev.length + 10 }
        ]);
        setSelectedId(newId);
        setActiveTab(1);
        setRecoveryData(null);
        setAutoSaveReady(true);
        showToast('Shared text added to canvas', 'success');
      }
    });

    if ('launchQueue' in window) {
      window.launchQueue.setConsumer(async (launchParams) => {
        if (!launchParams?.files?.length) return;
        try {
          const file = await launchParams.files[0].getFile();
          if (file && file.name.toLowerCase().endsWith('.adp')) {
            externalLaunchHandledRef.current = true;
            setRecoveryData(null);
            setAutoSaveReady(true);
            const buffer = await file.arrayBuffer();
            await executeImportAdpRef.current?.(buffer);
            showToast(`Opened ${file.name}`, 'success');
          }
        } catch {
          showToast('Failed to open .adp file', 'error');
        }
      });
    }

    return () => {
      unsubDrafts();
      registerCanvasSampler(null);
    };
  }, []);

  useEffect(() => {
    if ((!communityOpen && !quotesOpen && !notifsOpen) || authInitRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    authInitRef.current = true;
    import('./online/firebaseClient')
      .then(({ subscribeAuth }) => subscribeAuth(setOnlineUser))
      .catch(() => {});
  }, [communityOpen, quotesOpen, notifsOpen]);

  useEffect(() => {
    const t1 = setTimeout(() => setBootSplash('hiding'), 1050);
    const t2 = setTimeout(() => setBootSplash('gone'), 1380);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);

  const refreshNotifications = useCallback(async (force = false, notifyNew = false) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    setNotifsLoading(true);
    try {
      const { fetchAppNotifications } = await import('./online/firebaseClient');
      const list = await fetchAppNotifications(force);
      setNotifications(list);
      const seenId = localStorage.getItem(LAST_SEEN_NOTIF_KEY) || '';
      if (!list.length) {
        setUnreadNotifCount(0);
      } else {
        const idx = seenId ? list.findIndex((x) => x.id === seenId) : list.length;
        const unread = idx === -1 ? list.length : idx;
        setUnreadNotifCount(unread);
        if (notifyNew && unread > 0) {
          const newest = list[0];
          const prefix = newest.type === 'update' ? `App Update ${newest.version || ''}` : 'Notice';
          showToast(`${prefix}: ${newest.title}`, 'info');
          sendLocalBrowserNotif(`${prefix} — ${newest.title}`, newest.message);
        }
      }
    } catch {} finally {
      setNotifsLoading(false);
    }
  }, []);

  useEffect(() => {
    let sawActive = false;
    let hideTimer = null;
    const unsubOff = subscribeOfflineProgress((st) => {
      setOfflineSync(st);
      if (st.active) sawActive = true;
      if (st.done && sawActive) {
        setReadyNotice(true);
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => setReadyNotice(false), 2400);
      }
    });
    const unsubUpd = subscribeAppUpdate((st) => {
      if (st?.available) {
        setSwUpdateAvailable(true);
        showToast('New app update available! Tap Bell icon to update.', 'info');
        sendLocalBrowserNotif("Adnan's Diary Update", 'A new version is available. Open Updates to refresh.');
      }
    });
    const checkInstall = () => {
      setCanInstall(canShowNativeInstall());
      if (shouldAutoShowInstallPopup()) setInstallPopupOpen(true);
    };
    const unsubInst = subscribeInstallReady(checkInstall);
    const initCheckTimer = setTimeout(checkInstall, 1500);
    const notifBootTimer = setTimeout(() => refreshNotifications(false, true), 2600);

    const onBackOnline = () => {
      checkLiveVersionUpdate();
      refreshNotifications(true, true);
    };
    window.addEventListener('online', onBackOnline);

    return () => {
      unsubOff();
      unsubUpd();
      unsubInst();
      clearTimeout(hideTimer);
      clearTimeout(initCheckTimer);
      clearTimeout(notifBootTimer);
      window.removeEventListener('online', onBackOnline);
    };
  }, [refreshNotifications]);

  useEffect(() => {
    if (notifsOpen && notifications.length > 0) {
      try { localStorage.setItem(LAST_SEEN_NOTIF_KEY, notifications[0].id); } catch {}
      setUnreadNotifCount(0);
    }
  }, [notifsOpen, notifications]);

  const installModalVisible = bootSplash === 'gone' && installPopupOpen && !recoveryData;

  const overlayDepth =
    (installModalVisible ? 1 : 0) +
    (notifsOpen ? 1 : 0) +
    (communityOpen ? 1 : 0) +
    (quotesOpen ? 1 : 0) +
    (adpNameModal ? 1 : 0) +
    (confirmDialog ? 1 : 0) +
    (confirmDraftSwitch ? 1 : 0) +
    (draftNameModal ? 1 : 0) +
    (confirmThemeSwitch ? 1 : 0) +
    (editModal ? 1 : 0) +
    (exportModal ? 1 : 0) +
    (watermarkModalOpen ? 1 : 0) +
    (layerEraserTarget ? 1 : 0) +
    (layerCropSrc ? 1 : 0) +
    (cropModalOpen ? 1 : 0) +
    (draftsModalOpen ? 1 : 0) +
    (fullscreenView ? 1 : 0) +
    (layersModal ? 1 : 0) +
    (shapeBuilderOpen ? 1 : 0) +
    (drawMode ? 1 : 0) +
    (zoomMode ? 1 : 0);

  const backActionsRef = useRef({});
  backActionsRef.current = {
    installModalVisible, setInstallPopupOpen,
    notifsOpen, setNotifsOpen,
    communityOpen, setCommunityOpen,
    quotesOpen, setQuotesOpen,
    adpNameModal, setAdpNameModal,
    confirmDialog, setConfirmDialog,
    confirmDraftSwitch, setConfirmDraftSwitch,
    draftNameModal, setDraftNameModal, savingDraft,
    confirmThemeSwitch, setConfirmThemeSwitch,
    editModal, setEditModal,
    exportModal, setExportModal, exporting,
    watermarkModalOpen, setWatermarkModalOpen,
    layerEraserTarget, setLayerEraserTarget,
    layerCropSrc, setLayerCropSrc,
    cropModalOpen, setCropModalOpen,
    draftsModalOpen, setDraftsModalOpen,
    fullscreenView, setFullscreenView,
    layersModal, setLayersModal,
    shapeBuilderOpen, setShapeBuilderOpen,
    drawMode, setDrawMode,
    zoomMode, setZoomMode
  };

  useEffect(() => {
    const pushed = pushedDepthRef.current;
    if (overlayDepth > pushed) {
      const addCount = overlayDepth - pushed;
      pushedDepthRef.current = overlayDepth;
      for (let i = 0; i < addCount; i++) {
        try { window.history.pushState({ adnanOverlay: true, d: pushed + i + 1 }, ''); } catch {}
      }
    } else if (overlayDepth < pushed) {
      const dropCount = pushed - overlayDepth;
      pushedDepthRef.current = overlayDepth;
      ignorePopCountRef.current += 1;
      try { window.history.go(-dropCount); } catch {}
    }
  }, [overlayDepth]);

  useEffect(() => {
    const onPopState = () => {
      if (ignorePopCountRef.current > 0) {
        ignorePopCountRef.current -= 1;
        return;
      }

      const a = backActionsRef.current;
      const closeTop = () => {
        if (a.installModalVisible) { markInstallPopupDismissed(); a.setInstallPopupOpen(false); return true; }
        if (a.notifsOpen) { a.setNotifsOpen(false); return true; }
        if (a.communityOpen) { a.setCommunityOpen(false); return true; }
        if (a.quotesOpen) { a.setQuotesOpen(false); return true; }
        if (a.adpNameModal) { a.adpNameModal.resolve?.(false); a.setAdpNameModal(null); return true; }
        if (a.confirmDialog) { a.confirmDialog.onCancel?.(); a.setConfirmDialog(null); return true; }
        if (a.confirmDraftSwitch) { a.setConfirmDraftSwitch(null); return true; }
        if (a.draftNameModal) {
          if (!a.savingDraft) {
            pendingAfterDraftRef.current = null;
            a.setDraftNameModal(false);
          }
          return true;
        }
        if (a.confirmThemeSwitch) { a.setConfirmThemeSwitch(null); return true; }
        if (a.editModal) { a.setEditModal(false); return true; }
        if (a.exportModal) { if (!a.exporting) a.setExportModal(false); return true; }
        if (a.watermarkModalOpen) { a.setWatermarkModalOpen(false); return true; }
        if (a.layerEraserTarget) { a.setLayerEraserTarget(null); return true; }
        if (a.layerCropSrc) { a.setLayerCropSrc(null); return true; }
        if (a.cropModalOpen) { a.setCropModalOpen(false); return true; }
        if (a.draftsModalOpen) { a.setDraftsModalOpen(false); return true; }
        if (a.fullscreenView) { a.setFullscreenView(false); return true; }
        if (a.layersModal) { a.setLayersModal(false); return true; }
        if (a.shapeBuilderOpen) { a.setZoomMode(false); a.setShapeBuilderOpen(false); return true; }
        if (a.drawMode) { a.setDrawMode(false); return true; }
        if (a.zoomMode) { a.setZoomMode(false); return true; }
        return false;
      };

      if (closeTop()) {
        pushedDepthRef.current = Math.max(0, pushedDepthRef.current - 1);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    let active = true;
    const startTimer = setTimeout(() => {
      import('./library/default-themes/loadThemes')
        .then(({ getDefaultThemeList, loadDefaultThemePreviews }) => {
          if (!active) return;
          const list = getDefaultThemeList();
          setDefaultThemes(list);
          if (list.length) {
            loadDefaultThemePreviews(list, (updatedItem, idx) => {
              if (!active) return;
              setDefaultThemes((prev) => {
                if (!prev[idx]) return prev;
                const next = [...prev];
                next[idx] = updatedItem;
                return next;
              });
            });
          }
        })
        .catch(() => {});
    }, 350);
    return () => {
      active = false;
      clearTimeout(startTimer);
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    loadAutoProject().then((saved) => {
      if (!mounted) return;
      if (externalLaunchHandledRef.current) {
        setAutoSaveReady(true);
        return;
      }
      if (saved && Array.isArray(saved.layers) && saved.bgConfig) setRecoveryData(saved);
      else setAutoSaveReady(true);
    });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    latestStateRef.current = { bgConfig, layers, canvasSize };
    if (skipHistoryRef.current) { skipHistoryRef.current = false; return; }
    const prevSnap = committedRef.current;
    if (bgConfig === prevSnap.bgConfig && layers === prevSnap.layers && canvasSize === prevSnap.canvasSize) {
      if (pendingHistoryRef.current) { pendingHistoryRef.current = false; setHasPendingHistory(false); }
      return;
    }
    if (autoSaveEnabled) setHasAutoSavedWork(true);
    if (!pendingHistoryRef.current) { pendingHistoryRef.current = true; setHasPendingHistory(true); }
    clearTimeout(historyTimerRef.current);
    historyTimerRef.current = setTimeout(() => {
      const currentSnap = cloneSnap(bgConfig, layers, canvasSize);
      if (!snapsEqual(currentSnap, committedRef.current)) {
        setHistory((prev) => [...prev.slice(-30), committedRef.current]);
        setFuture([]);
        committedRef.current = currentSnap;
      }
      pendingHistoryRef.current = false;
      setHasPendingHistory(false);
    }, 300);
    return () => clearTimeout(historyTimerRef.current);
  }, [bgConfig, layers, canvasSize, autoSaveEnabled]);

  useEffect(() => {
    const gcTimer = setTimeout(() => {
      const activeUrls = new Set();
      collectBlobUrlsFromSnap(activeUrls, bgConfig, layers);
      collectBlobUrlsFromSnap(activeUrls, committedRef.current?.bgConfig, committedRef.current?.layers);
      for (const snap of historyRef.current) collectBlobUrlsFromSnap(activeUrls, snap.bgConfig, snap.layers);
      for (const snap of futureRef.current) collectBlobUrlsFromSnap(activeUrls, snap.bgConfig, snap.layers);
      if (watermark?.imageSrc && String(watermark.imageSrc).startsWith('blob:')) activeUrls.add(watermark.imageSrc);
      if (recoveryData) collectBlobUrlsFromSnap(activeUrls, recoveryData.bgConfig, recoveryData.layers);
      if (layerCropSrc?.src && String(layerCropSrc.src).startsWith('blob:')) activeUrls.add(layerCropSrc.src);
      if (layerEraserTarget?.src && String(layerEraserTarget.src).startsWith('blob:')) activeUrls.add(layerEraserTarget.src);
      if (layerEraserTarget?.rawSrc && String(layerEraserTarget.rawSrc).startsWith('blob:')) activeUrls.add(layerEraserTarget.rawSrc);
      revokeUnusedBlobUrls(activeUrls);
    }, 1200);
    return () => clearTimeout(gcTimer);
  }, [bgConfig, layers, history, future, watermark, recoveryData, layerCropSrc, layerEraserTarget]);

  useEffect(() => {
    if (!autoSaveReady || !autoSaveEnabled) return;
    const timer = setTimeout(() => saveAutoProject(bgConfig, layers, canvasSize), 450);
    return () => clearTimeout(timer);
  }, [bgConfig, layers, canvasSize, autoSaveReady, autoSaveEnabled]);

  useEffect(() => {
    const flushSave = () => {
      if (autoSaveReady && autoSaveEnabled) {
        saveAutoProject(latestStateRef.current.bgConfig, latestStateRef.current.layers, latestStateRef.current.canvasSize);
      }
    };
    const onVisChange = () => { if (document.visibilityState === 'hidden') flushSave(); };
    window.addEventListener('pagehide', flushSave);
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      window.removeEventListener('pagehide', flushSave);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }, [autoSaveReady, autoSaveEnabled]);

  const handleTabChange = useCallback((nextTab) => {
    if (nextTab === 4) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        showToast(OFFLINE_MSG, 'info');
        return;
      }
      setCommunityOpen(true);
      return;
    }
    setActiveTab(nextTab);
    const curLayers = latestStateRef.current.layers;
    const curSel = curLayers.find((l) => l.id === selectedIdRef.current) || null;
    if (nextTab === 1 && (!curSel || curSel.type !== 'text')) {
      const lastText = [...curLayers].reverse().find((l) => l.type === 'text' && l.visible !== false && !l.locked);
      if (lastText) setSelectedId(lastText.id);
    } else if (nextTab === 2 && (!curSel || (curSel.type !== 'shape' && curSel.type !== 'sticker' && curSel.type !== 'image'))) {
      const lastObj = [...curLayers].reverse().find((l) => (l.type === 'shape' || l.type === 'sticker' || l.type === 'image') && l.visible !== false && !l.locked);
      if (lastObj) setSelectedId(lastObj.id);
    }
  }, []);

  const handleSelectLayer = useCallback((id) => {
    setSelectedId(id);
    if (!id) return;
    const target = latestStateRef.current.layers.find((l) => l.id === id);
    if (!target) return;
    if (target.type === 'text') setActiveTab(1);
    else if (target.type === 'shape' || target.type === 'sticker' || target.type === 'image') setActiveTab(2);
  }, []);

  const updateLayer = useCallback((id, patch) => {
    setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }, []);

  const handleBatchUpdateLayers = useCallback((updatesMap) => {
    if (!updatesMap) return;
    setLayers((prev) => prev.map((l) => (updatesMap[l.id] ? { ...l, ...updatesMap[l.id] } : l)));
  }, []);

  const handleOpenLayerCrop = async () => {
    if (!selectedLayer) return;
    if (selectedLayer.type === 'image' || selectedLayer.type === 'sticker') {
      if (selectedLayer.src) setLayerCropSrc({ id: selectedLayer.id, src: selectedLayer.src, wasShape: false });
    } else if (selectedLayer.type === 'shape') {
      try {
        const { svgShapeToImage } = await import('./utils/canvasExporter');
        const img = await svgShapeToImage(
          selectedLayer.shapeId, selectedLayer.color,
          selectedLayer.strokeEnabled ? (selectedLayer.strokeColor || '#ffffff') : null,
          selectedLayer.strokeEnabled ? (selectedLayer.strokeWidth ?? 2) : 0,
          selectedLayer.customShape, Boolean(selectedLayer.strokeDash), Boolean(selectedLayer.shapeFillOff)
        );
        const w = 600, h = Math.max(100, Math.round(w * ((selectedLayer.height || selectedLayer.width || 110) / (selectedLayer.width || 110))));
        const off = document.createElement('canvas');
        off.width = w; off.height = h;
        off.getContext('2d').drawImage(img, 0, 0, w, h);
        setLayerCropSrc({ id: selectedLayer.id, src: off.toDataURL('image/png'), wasShape: true });
      } catch {
        showToast('Unable to prepare shape for crop', 'error');
      }
    }
  };

  const handleOpenLayerEraser = () => {
    if (!selectedLayer || (selectedLayer.type !== 'image' && selectedLayer.type !== 'sticker') || !selectedLayer.src) return;
    setLayerEraserTarget({ id: selectedLayer.id, src: selectedLayer.src, rawSrc: selectedLayer.rawSrc || selectedLayer.src });
  };

  const handleCopyStyle = (layer) => {
    if (!layer) return;
    if (layer.type === 'text') {
      const data = {};
      TEXT_STYLE_KEYS.forEach((k) => { if (layer[k] !== undefined) data[k] = layer[k]; });
      setCopiedStyle({ kind: 'text', data });
    } else {
      const data = {};
      [...OBJECT_SHARED_STYLE_KEYS, ...SHAPE_ONLY_STYLE_KEYS, ...MEDIA_ONLY_STYLE_KEYS].forEach((k) => {
        if (layer[k] !== undefined) data[k] = layer[k];
      });
      setCopiedStyle({ kind: layer.type, data });
    }
  };

  const handlePasteStyle = (targetLayer) => {
    if (!targetLayer || !copiedStyle) return;
    if (targetLayer.type === 'text' && copiedStyle.kind === 'text') { updateLayer(targetLayer.id, { ...copiedStyle.data }); return; }
    if (targetLayer.type !== 'text' && copiedStyle.kind !== 'text') {
      const allowedKeys = targetLayer.type === 'shape'
        ? [...OBJECT_SHARED_STYLE_KEYS, ...SHAPE_ONLY_STYLE_KEYS]
        : [...OBJECT_SHARED_STYLE_KEYS, ...MEDIA_ONLY_STYLE_KEYS];
      const patch = {};
      allowedKeys.forEach((k) => { if (copiedStyle.data[k] !== undefined) patch[k] = copiedStyle.data[k]; });
      updateLayer(targetLayer.id, patch);
    }
  };

  const requestConfirm = (opts) => setConfirmDialog(opts);
  const requestDelete = useCallback((message, onConfirm) => {
    setConfirmDialog({ title: 'Confirm Delete', message, confirmLabel: 'Delete', confirmColor: '#e11d48', onConfirm });
  }, []);

  const handleMergeLayers = (ids) => {
    const idSet = new Set(ids);
    const targetLayers = layers.filter((l) => idSet.has(l.id));
    if (targetLayers.length < 2) return Promise.resolve(false);
    return new Promise((resolve) => {
      requestConfirm({
        title: 'Merge Layers',
        message: `Merge ${targetLayers.length} selected layers into one image layer?`,
        confirmLabel: 'Merge',
        confirmColor: '#0284c7',
        onCancel: () => resolve(false),
        onConfirm: async () => {
          try {
            const { drawSingleLayerToCtx } = await import('./utils/canvasExporter');
            const cw = canvasSize.width || 1080, ch = canvasSize.height || 1080;
            const liveW = canvasRef.current?.clientWidth || previewW;
            const off = document.createElement('canvas');
            off.width = cw; off.height = ch;
            const ctx = off.getContext('2d');
            for (const l of targetLayers) await drawSingleLayerToCtx(ctx, l, cw, ch, cw / liveW);
            const mergedUrl = dataUrlToBlobUrl(off.toDataURL('image/png'));
            let lastSelectedIdx = 0;
            layers.forEach((l, idx) => { if (idSet.has(l.id)) lastSelectedIdx = idx; });
            const insertAt = layers.slice(0, lastSelectedIdx + 1).filter((l) => !idSet.has(l.id)).length;
            const mergedLayer = { id: uid(), type: 'image', label: `Merged (${targetLayers.length})`, src: mergedUrl, x: 50, y: 50, width: liveW, opacity: 1, z: lastSelectedIdx + 10 };
            const remaining = layers.filter((l) => !idSet.has(l.id));
            remaining.splice(insertAt, 0, mergedLayer);
            setLayers(remaining); setSelectedId(mergedLayer.id);
            resolve(true);
          } catch (err) {
            showToast('Merge failed: ' + (err?.message || ''), 'error');
            resolve(false);
          }
        }
      });
    });
  };

  const handleMultiDelete = (ids, onDone) => {
    const idSet = new Set(ids);
    if (!idSet.size) return;
    requestDelete(`Delete ${idSet.size} selected layers?`, () => {
      setLayers((prev) => prev.filter((l) => !idSet.has(l.id)));
      if (idSet.has(selectedId)) setSelectedId(null);
      onDone?.();
    });
  };

  const handleMultiLock = (ids) => {
    const idSet = new Set(ids);
    setLayers((prev) => {
      const targets = prev.filter((l) => idSet.has(l.id));
      const allLocked = targets.length > 0 && targets.every((l) => l.locked);
      return prev.map((l) => (idSet.has(l.id) ? { ...l, locked: !allLocked } : l));
    });
  };

  const handleMultiToggleVisible = (ids) => {
    const idSet = new Set(ids);
    setLayers((prev) => {
      const targets = prev.filter((l) => idSet.has(l.id));
      const anyVisible = targets.some((l) => l.visible !== false);
      return prev.map((l) => (idSet.has(l.id) ? { ...l, visible: !anyVisible } : l));
    });
  };

  const resetProjectHistoryAndZoom = (nextBg, nextLayers, nextSize) => {
    clearTimeout(historyTimerRef.current);
    skipHistoryRef.current = true; pendingHistoryRef.current = false;
    committedRef.current = cloneSnap(nextBg, nextLayers, nextSize);
    setHistory([]); setFuture([]); setHasPendingHistory(false);
    setZoomMode(false); setZoom(1); setPan({ x: 0, y: 0 });
  };

  const handleAcceptRecovery = () => {
    if (!recoveryData) return;
    clearTimeout(historyTimerRef.current);
    skipHistoryRef.current = true; pendingHistoryRef.current = false;
    const hydrated = hydrateProjectForLiveState(recoveryData.bgConfig, recoveryData.layers);
    const nextSize = { ...(recoveryData.canvasSize || DEFAULT_CANVAS_SIZE) };
    const snap = cloneSnap(hydrated.bg, hydrated.layers, nextSize);
    committedRef.current = snap;
    setBgConfig(snap.bgConfig); setLayers(snap.layers); setCanvasSize(snap.canvasSize);
    const first = snap.layers.find((l) => l.type === 'text') || snap.layers[0];
    setSelectedId(first ? first.id : null);
    setHistory([]); setFuture([]); setHasPendingHistory(false);
    setHasAutoSavedWork(true); setRecoveryData(null); setAutoSaveReady(true);
  };

  const handleDeclineRecovery = () => { clearAutoProject(); setHasAutoSavedWork(false); setRecoveryData(null); setAutoSaveReady(true); };

  const handleToggleAutoSave = useCallback(() => {
    setAutoSaveEnabled((prev) => {
      const next = !prev;
      localStorage.setItem('adnans_autosave_pref', String(next));
      if (!next) { clearAutoProject(); setHasAutoSavedWork(false); }
      return next;
    });
  }, []);

  const handleUndo = useCallback(() => {
    clearTimeout(historyTimerRef.current);
    const st = latestStateRef.current;
    const currentSnap = cloneSnap(st.bgConfig, st.layers, st.canvasSize);
    if (!snapsEqual(currentSnap, committedRef.current)) {
      const target = cloneSnap(committedRef.current.bgConfig, committedRef.current.layers, committedRef.current.canvasSize);
      skipHistoryRef.current = true; pendingHistoryRef.current = false;
      setFuture((prev) => [...prev.slice(-30), currentSnap]);
      setLayers(target.layers); setBgConfig(target.bgConfig); setCanvasSize(target.canvasSize); setHasPendingHistory(false);
      return;
    }
    const prevHist = historyRef.current;
    if (!prevHist.length) return;
    const last = cloneSnap(prevHist[prevHist.length - 1].bgConfig, prevHist[prevHist.length - 1].layers, prevHist[prevHist.length - 1].canvasSize);
    skipHistoryRef.current = true; pendingHistoryRef.current = false;
    committedRef.current = last;
    setHistory(prevHist.slice(0, -1));
    setFuture((f) => [...f.slice(-30), currentSnap]);
    setLayers(last.layers); setBgConfig(last.bgConfig); setCanvasSize(last.canvasSize); setHasPendingHistory(false);
  }, []);

  const handleRedo = useCallback(() => {
    clearTimeout(historyTimerRef.current);
    const prevFuture = futureRef.current;
    if (!prevFuture.length) return;
    const st = latestStateRef.current;
    const currentSnap = cloneSnap(st.bgConfig, st.layers, st.canvasSize);
    const next = cloneSnap(prevFuture[prevFuture.length - 1].bgConfig, prevFuture[prevFuture.length - 1].layers, prevFuture[prevFuture.length - 1].canvasSize);
    skipHistoryRef.current = true; pendingHistoryRef.current = false;
    committedRef.current = next;
    setFuture(prevFuture.slice(0, -1));
    setHistory((h) => [...h.slice(-30), currentSnap]);
    setLayers(next.layers); setBgConfig(next.bgConfig); setCanvasSize(next.canvasSize); setHasPendingHistory(false);
  }, []);

  const handleCopyLayer = (id) => {
    const target = layers.find((l) => l.id === id);
    if (!target) return;
    const copy = { ...target, ...(target.customShape ? { customShape: { ...target.customShape } } : {}), id: uid(), x: Math.min(92, target.x + 5), y: Math.min(92, target.y + 5) };
    setLayers((prev) => [...prev, copy]); setSelectedId(copy.id);
  };

  const handleMoveLayer = (id, direction) => {
    const idx = layers.findIndex((l) => l.id === id);
    if (idx === -1) return;
    const copy = [...layers], [item] = copy.splice(idx, 1);
    if (direction === 'front') copy.push(item); else copy.unshift(item);
    setLayers(copy);
  };

  const executeApplyTheme = async (theme) => {
    try {
      const { loadDefaultAdpTheme } = await import('./library/default-themes/loadThemes');
      const loaded = await loadDefaultAdpTheme(theme.adpUrl);
      setGroupIds([]); setActiveDraftId(null);
      const nextSize = loaded.canvasSize || DEFAULT_CANVAS_SIZE;
      const hydrated = hydrateProjectForLiveState(loaded.bg, loaded.layers.map((l) => ({ ...l, ...(l.customShape ? { customShape: { ...l.customShape } } : {}), id: uid() })));
      resetProjectHistoryAndZoom(hydrated.bg, hydrated.layers, nextSize);
      setBgConfig(hydrated.bg); setCanvasSize(nextSize); setLayers(hydrated.layers);
      const txt = hydrated.layers.find((l) => l.type === 'text');
      setSelectedId(txt ? txt.id : hydrated.layers[0]?.id || null);
      if (autoSaveEnabled) setHasAutoSavedWork(true);
    } catch (err) {
      showToast('Failed to load theme: ' + err.message, 'error');
    }
  };

  const executeImportAdp = async (buffer) => {
    try {
      const { parseAdpFile } = await import('./utils/adpHandler');
      const loaded = await parseAdpFile(buffer);
      setGroupIds([]); setActiveDraftId(null);
      const nextSize = loaded.canvasSize || DEFAULT_CANVAS_SIZE;
      const hydrated = hydrateProjectForLiveState(loaded.bg, loaded.layers.map((l) => ({ ...l, ...(l.customShape ? { customShape: { ...l.customShape } } : {}), id: uid() })));
      resetProjectHistoryAndZoom(hydrated.bg, hydrated.layers, nextSize);
      setBgConfig(hydrated.bg); setCanvasSize(nextSize); setLayers(hydrated.layers);
      const txt = hydrated.layers.find((l) => l.type === 'text');
      setSelectedId(txt ? txt.id : hydrated.layers[0]?.id || null);
      if (autoSaveEnabled) setHasAutoSavedWork(true);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };
  executeImportAdpRef.current = executeImportAdp;

  const handleApplyTheme = async (theme) => {
    if (autoSaveEnabled && hasAutoSavedWork) { setConfirmThemeSwitch({ type: 'defaultTheme', theme }); return; }
    await executeApplyTheme(theme);
  };

  const handleImportAdp = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      if (autoSaveEnabled && hasAutoSavedWork) setConfirmThemeSwitch({ type: 'adpBuffer', buffer, name: file.name });
      else await executeImportAdp(buffer);
    } finally { e.target.value = ''; }
  };

  const runConfirmedSwitch = async (saveFirst = false) => {
    if (!confirmThemeSwitch) return;
    const pending = confirmThemeSwitch;
    setConfirmThemeSwitch(null);
    if (saveFirst) {
      pendingAfterDraftRef.current = { kind: 'theme', data: pending };
      const curList = draftsRef.current, curDraft = curList.find((d) => d.id === activeDraftId);
      setDraftNameValue(curDraft ? curDraft.title : `Draft ${curList.length + 1}`);
      setDraftNameModal(true);
      return;
    }
    if (pending.type === 'defaultTheme') await executeApplyTheme(pending.theme);
    else if (pending.type === 'adpBuffer') await executeImportAdp(pending.buffer);
  };

  const handleOpenSaveDraft = useCallback(() => {
    const curList = draftsRef.current, curDraft = curList.find((d) => d.id === activeDraftId);
    setDraftNameValue(curDraft ? curDraft.title : `Draft ${curList.length + 1}`);
    setDraftNameModal(true);
  }, [activeDraftId]);

  const handleConfirmSaveDraft = async (asNew = false) => {
    if (savingDraft) return;
    setSavingDraft(true);
    try {
      const { renderCanvasToElement } = await import('./utils/canvasExporter');
      const thumbCanvas = await renderCanvasToElement({ canvasSize, bgConfig, layers, liveWidth: canvasRef.current?.clientWidth || previewW, maxThumbDim: 330 });
      const saved = await saveProjectDraft({ id: asNew ? null : activeDraftId, title: draftNameValue || `Draft ${drafts.length + 1}`, thumbnail: thumbCanvas.toDataURL('image/png'), bgConfig, layers, canvasSize });
      setActiveDraftId(saved.id); setDraftNameModal(false); showToast('Saved as Draft', 'success');
      const nextAction = pendingAfterDraftRef.current;
      pendingAfterDraftRef.current = null;
      if (nextAction?.kind === 'theme') {
        if (nextAction.data.type === 'defaultTheme') await executeApplyTheme(nextAction.data.theme);
        else if (nextAction.data.type === 'adpBuffer') await executeImportAdp(nextAction.data.buffer);
      } else if (nextAction?.kind === 'draft') executeOpenDraft(nextAction.data);
    } catch (err) {
      showToast('Failed to save draft: ' + (err?.message || ''), 'error');
    } finally { setSavingDraft(false); }
  };

  const executeOpenDraft = (draft) => {
    if (!draft) return;
    setGroupIds([]);
    const nextSize = { ...(draft.canvasSize || DEFAULT_CANVAS_SIZE) };
    const hydrated = hydrateProjectForLiveState(draft.bgConfig || INITIAL_BG, (draft.layers || []).map((l) => ({ ...l, ...(l.customShape ? { customShape: { ...l.customShape } } : {}), id: l.id || uid() })));
    resetProjectHistoryAndZoom(hydrated.bg, hydrated.layers, nextSize);
    setBgConfig(hydrated.bg); setCanvasSize(nextSize); setLayers(hydrated.layers);
    const txt = hydrated.layers.find((l) => l.type === 'text');
    setSelectedId(txt ? txt.id : hydrated.layers[0]?.id || null);
    setActiveDraftId(draft.id); setDraftsModalOpen(false);
    if (autoSaveEnabled) setHasAutoSavedWork(true);
  };

  const handleRequestOpenDraft = (draft) => setConfirmDraftSwitch(draft);
  const runConfirmedDraftSwitch = async (saveFirst = false) => {
    if (!confirmDraftSwitch) return;
    const target = confirmDraftSwitch;
    setConfirmDraftSwitch(null);
    if (saveFirst) {
      pendingAfterDraftRef.current = { kind: 'draft', data: target };
      const curList = draftsRef.current, curDraft = curList.find((d) => d.id === activeDraftId);
      setDraftNameValue(curDraft ? curDraft.title : `Draft ${curList.length + 1}`);
      setDraftNameModal(true);
      return;
    }
    executeOpenDraft(target);
  };

  const handleDeleteDraft = (draft) => {
    requestDelete(`Delete "${draft.title}" draft?`, async () => {
      await deleteProjectDraft(draft.id);
      if (activeDraftId === draft.id) setActiveDraftId(null);
    });
  };

  const handleAddText = useCallback(() => {
    setGroupIds([]);
    const newId = uid();
    setLayers((prev) => [...prev, { id: newId, type: 'text', text: 'New text layer...', font: getDefaultFont(), fontSize: 22, color: '#f8fafc', x: 50, y: 50, width: null, shadow: true, z: prev.length + 10 }]);
    setSelectedId(newId); setActiveTab(1);
  }, []);

  const handleAddShape = (shapeId) => {
    setGroupIds([]);
    const newId = uid();
    setLayers((prev) => [...prev, { id: newId, type: 'shape', shapeId, x: 50, y: 50, width: 110, height: 110, color: '#fda4af', opacity: 0.85, z: prev.length + 5 }]);
    setSelectedId(newId); setActiveTab(2);
  };

  const handleAddCustomShape = (payload = {}) => {
    const { customShape, color, label } = payload;
    setGroupIds([]);
    const newId = uid();
    setLayers((prev) => [...prev, { id: newId, type: 'shape', shapeId: 'custom', label: label || 'Custom Shape', customShape, x: 50, y: 50, width: 120, height: 120, color: color || '#fda4af', opacity: 0.92, z: prev.length + 5 }]);
    setSelectedId(newId); setActiveTab(2); setZoomMode(false); setShapeBuilderOpen(false);
  };

  const handleSaveAndAddCustomShape = ({ customShape, color, label }) => {
    const item = { id: `ucs-${Date.now()}`, label: label || 'Custom Shape', color: color || '#fda4af', customShape };
    setUserCustomShapes((prev) => {
      const next = [item, ...prev];
      try { localStorage.setItem(USER_SHAPES_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
    handleAddCustomShape({ customShape, color, label });
  };

  const handleDeleteCustomShape = (sh) => {
    requestDelete(`Delete "${sh.label}" shape?`, () => {
      setUserCustomShapes((prev) => {
        const next = prev.filter((x) => x.id !== sh.id);
        try { localStorage.setItem(USER_SHAPES_KEY, JSON.stringify(next)); } catch {}
        return next;
      });
    });
  };

  const handleAddStickerUrl = (src, name = 'Sticker') => {
    setGroupIds([]);
    const newId = uid();
    setLayers((prev) => [...prev, { id: newId, type: 'sticker', label: name, src, x: 50, y: 50, width: 120, opacity: 1, z: prev.length + 10 }]);
    setSelectedId(newId); setActiveTab(2);
  };

  const handleAddMediaLayer = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setGroupIds([]);
      const newId = uid();
      setLayers((prev) => [...prev, { id: newId, type: 'image', label: 'Photo Layer', src: dataUrlToBlobUrl(reader.result), x: 50, y: 50, width: 180, opacity: 1, z: prev.length + 10 }]);
      setSelectedId(newId); setActiveTab(2);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleFinishDrawing = useCallback(({ src, x, y, width }) => {
    setGroupIds([]);
    const newId = uid();
    setLayers((prev) => [...prev, { id: newId, type: 'image', label: 'Drawing', src: dataUrlToBlobUrl(src), x, y, width, opacity: 1, z: prev.length + 10 }]);
    setSelectedId(newId); setActiveTab(2); setDrawMode(false);
  }, []);

  const handleDeleteSelected = useCallback(() => {
    const curSel = latestStateRef.current.layers.find((l) => l.id === selectedIdRef.current);
    if (!curSel) return;
    requestDelete('Delete selected layer?', () => {
      setLayers((prev) => prev.filter((l) => l.id !== curSel.id));
      setSelectedId(null);
    });
  }, [requestDelete]);

  const handleOpenEdit = useCallback((explicitLayer = null) => {
    const target = explicitLayer || latestStateRef.current.layers.find((l) => l.id === selectedIdRef.current);
    if (!target || target.type !== 'text') return;
    setSelectedId(target.id); setEditValue(target.text); setEditModal(true);
  }, []);

  const handleSaveEdit = () => { if (selectedId) updateLayer(selectedId, { text: editValue }); setEditModal(false); };

  const handleUploadBg = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const bgUrl = dataUrlToBlobUrl(reader.result);
      setBgConfig({ ...bgConfig, libId: null, transparent: false, useImage: true, imageSrc: bgUrl, rawImageSrc: bgUrl, bgCrop: null, imageOpacity: 1 });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleOpenSaveModal = useCallback(() => {
    setExportName(`Adnans-Diary-${Date.now()}`);
    setExportFormat('png'); setExportScale(1); setExportQuality(0.92); setExportModal(true);
  }, []);

  const handleConfirmSaveImage = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const { renderCanvasToElement } = await import('./utils/canvasExporter');
      const isJpg = exportFormat === 'jpg';
      const canvas = await renderCanvasToElement({ canvasSize, bgConfig, layers, liveWidth: canvasRef.current?.clientWidth || previewW, exportOpts: { scaleMult: exportScale, fillTransparentForJpg: isJpg }, watermark });
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, isJpg ? 'image/jpeg' : 'image/png', isJpg ? exportQuality : undefined));
      if (!blob) throw new Error('Image render failed');
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.download = `${(exportName || `Adnans-Diary-${Date.now()}`).trim().replace(/[\\/:*?"<>|]/g, '-')}.${isJpg ? 'jpg' : 'png'}`;
      link.href = url; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      setExportModal(false); showToast('Image saved to device', 'success');
    } catch (err) {
      showToast('Failed to save image: ' + (err?.message || ''), 'error');
    } finally { setExporting(false); }
  };

  const handleExportAdp = useCallback(() => {
    setAdpNameDraft(`theme-${Date.now()}`);
    return new Promise((resolve) => setAdpNameModal({ resolve }));
  }, []);

  const confirmExportAdp = async () => {
    if (!adpNameModal) return;
    const { resolve } = adpNameModal;
    const rawName = adpNameDraft.trim();
    if (!rawName) { showToast('Enter a theme name', 'error'); return; }
    setAdpNameModal(null);
    try {
      const [{ renderCanvasToElement }, { createAdpBlob }] = await Promise.all([
        import('./utils/canvasExporter'),
        import('./utils/adpHandler')
      ]);
      const thumbCanvas = await renderCanvasToElement({ canvasSize, bgConfig, layers, liveWidth: canvasRef.current?.clientWidth || previewW, maxThumbDim: 330 });
      const thumbBlob = await new Promise((resolveBlob) => thumbCanvas.toBlob(resolveBlob, 'image/png'));
      const adpBlob = await createAdpBlob({ title: rawName, bgConfig, layers, canvasSize, thumbnailBlob: thumbBlob });
      const adpUrl = URL.createObjectURL(adpBlob);
      const adpLink = document.createElement('a');
      adpLink.download = `${rawName.replace(/\s+/g, '-').toLowerCase()}.adp`;
      adpLink.href = adpUrl; adpLink.click();
      setTimeout(() => URL.revokeObjectURL(adpUrl), 1000);
      showToast('Theme (.adp) saved', 'success'); resolve(true);
    } catch (err) {
      showToast('Export failed: ' + (err?.message || ''), 'error'); resolve(false);
    }
  };

  const handleBackupData = useCallback(async () => {
    setBackupBusy(true);
    try {
      const { createFullBackupZip } = await import('./utils/backupManager');
      const blob = await createFullBackupZip();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.download = `Adnans-Diary-Backup-${Date.now()}.zip`;
      link.href = url; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast('Backup archive saved', 'success');
    } catch (err) {
      showToast('Backup failed: ' + (err?.message || ''), 'error');
    } finally { setBackupBusy(false); }
  }, []);

  const handleRestoreFileChange = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    requestConfirm({
      title: 'Restore Backup',
      message: 'Restore custom fonts, stickers, backgrounds, styles, palettes, and watermark from this backup?',
      confirmLabel: 'Restore',
      confirmColor: '#0284c7',
      onConfirm: async () => {
        setBackupBusy(true);
        try {
          const { restoreFullBackupZip } = await import('./utils/backupManager');
          const res = await restoreFullBackupZip(file);
          if (res?.watermark) setWatermark(res.watermark);
          if (Array.isArray(res?.customShapes)) setUserCustomShapes(res.customShapes);
          showToast('Backup restored successfully', 'success');
        } catch (err) {
          showToast('Restore failed: ' + (err?.message || ''), 'error');
        } finally { setBackupBusy(false); }
      }
    });
  };

  const handleManualOfflineSync = useCallback(async () => {
    const res = await triggerManualOfflineSync();
    if (!res.ok) {
      if (res.reason === 'offline') showToast('অফলাইন ক্যাশ আপডেট করতে Wi-Fi বা মোবাইল ডাটা চালু করুন', 'error');
      else showToast('Offline sync unavailable right now', 'info');
      return;
    }
    showToast('Refreshing offline cache...', 'info');
  }, []);

  const handleInstallAction = useCallback(async () => {
    if (canShowNativeInstall()) { await triggerPwaInstall(); setCanInstall(canShowNativeInstall()); }
    else markInstallPopupDismissed();
    setInstallPopupOpen(false);
  }, []);

  const handleExportCurrentThemeBlob = async (title) => {
    const [{ renderCanvasToElement }, { createAdpBlob }] = await Promise.all([
      import('./utils/canvasExporter'),
      import('./utils/adpHandler')
    ]);
    const thumbCanvas = await renderCanvasToElement({ canvasSize, bgConfig, layers, liveWidth: canvasRef.current?.clientWidth || previewW, maxThumbDim: 330 });
    const thumbBlob = await new Promise((resolve) => thumbCanvas.toBlob(resolve, 'image/png'));
    const adpBlob = await createAdpBlob({ title: title || 'Community Theme', bgConfig, layers, canvasSize, thumbnailBlob: thumbBlob });
    return { adpBlob, thumbBlob };
  };

  const handleImportCommunityAsset = async ({ category, item, file, blob }) => {
    if (category === 'shape' && item?.customShape) {
      handleSaveAndAddCustomShape({ customShape: item.customShape, color: item.color || '#fda4af', label: item.title || 'Community Shape' });
      setCommunityOpen(false); showToast('Shape added to My Shapes & Canvas', 'success'); return;
    }
    if (category === 'font' && file) {
      const savedFont = await saveUserFont(file);
      if (selectedLayer && selectedLayer.type === 'text' && !selectedLayer.locked) updateLayer(selectedLayer.id, { font: savedFont.name });
      showToast('Font saved to My Fonts', 'success'); return;
    }
    if (category === 'sticker' && file) {
      const saved = await saveUserImageAsset('stickers', file);
      handleAddStickerUrl(dataUrlToBlobUrl(saved.src), item.title || saved.name);
      setCommunityOpen(false); showToast('Sticker saved & added', 'success'); return;
    }
    if (category === 'background' && file) {
      const saved = await saveUserImageAsset('backgrounds', file);
      const bgUrl = dataUrlToBlobUrl(saved.imageSrc);
      setBgConfig({ ...bgConfig, id: saved.id, libId: null, transparent: false, useImage: true, imageSrc: bgUrl, rawImageSrc: bgUrl, bgCrop: null, imageOpacity: 0.85 });
      setCommunityOpen(false); showToast('Background saved & applied', 'success'); return;
    }
    if (category === 'theme' && blob) {
      const buffer = await blob.arrayBuffer();
      setCommunityOpen(false);
      if (autoSaveEnabled && hasAutoSavedWork) setConfirmThemeSwitch({ type: 'adpBuffer', buffer, name: item.title || 'Theme' });
      else await executeImportAdp(buffer);
      showToast('Theme ready', 'success');
    }
  };

  const handleUseCommunityQuote = (quoteText) => {
    setGroupIds([]);
    if (selectedLayer && selectedLayer.type === 'text' && !selectedLayer.locked && (selectedLayer.text === 'Start a new design...' || selectedLayer.text === 'New text layer...')) {
      updateLayer(selectedLayer.id, { text: quoteText });
    } else {
      const newId = uid();
      setLayers((prev) => [...prev, { id: newId, type: 'text', text: quoteText, font: getDefaultFont(), fontSize: 22, color: '#f8fafc', x: 50, y: 50, width: null, shadow: true, z: prev.length + 10 }]);
      setSelectedId(newId);
    }
    setActiveTab(1); setQuotesOpen(false); showToast('Quote added to canvas', 'success');
  };

  const handlePublishNotification = async (payload) => {
    const { createAppNotification } = await import('./online/firebaseClient');
    const created = await createAppNotification(payload);
    setNotifications((prev) => [created, ...prev]);
    try { localStorage.setItem(LAST_SEEN_NOTIF_KEY, created.id); } catch {}
    setUnreadNotifCount(0);
  };

  const handleDeleteNotification = async (notifId) => {
    const { deleteAppNotification } = await import('./online/firebaseClient');
    await deleteAppNotification(notifId);
    setNotifications((prev) => prev.filter((x) => x.id !== notifId));
  };

  const handleSaveWatermark = async (nextConfig) => {
    setWatermark(await saveWatermarkConfig(nextConfig));
    setWatermarkModalOpen(false);
  };

  const handleCaptureCanvasDesign = async () => {
    const { captureTransparentDesign } = await import('./utils/canvasExporter');
    return captureTransparentDesign({ canvasSize, layers, liveWidth: canvasRef.current?.clientWidth || previewW });
  };

  const handleOpenShapesTab = useCallback(() => setActiveTab(2), []);
  const handleStartDrawingMode = useCallback(() => { setZoomMode(false); setGroupIds([]); setDrawMode(true); }, []);
  const handleCancelDrawingMode = useCallback(() => setDrawMode(false), []);
  const handleClickGallery = useCallback(() => galleryInputRef.current?.click(), []);
  const handleOpenQuotesModal = useCallback(() => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      showToast(OFFLINE_MSG, 'info');
      return;
    }
    setQuotesOpen(true);
  }, []);
  const handleOpenNotifications = useCallback(() => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      showToast(OFFLINE_MSG, 'info');
      return;
    }
    setNotifsOpen(true);
    refreshNotifications(true, false);
  }, [refreshNotifications]);
  const handleOpenDraftsModal = useCallback(() => setDraftsModalOpen(true), []);
  const handleOpenFullscreen = useCallback(() => setFullscreenView(true), []);
  const handleClickOpenAdp = useCallback(() => adpInputRef.current?.click(), []);
  const handleClickRestore = useCallback(() => backupInputRef.current?.click(), []);
  const handleOpenWatermarkModal = useCallback(() => setWatermarkModalOpen(true), []);
  const handleToggleZoom = useCallback(() => setZoomMode((z) => !z), []);
  const handleExitZoom = useCallback(() => setZoomMode(false), []);
  const handleToggleLayersDrawer = useCallback(() => setLayersModal(true), []);
  const handleExitGroupMove = useCallback(() => setGroupIds([]), []);
  const handleEditFromTop = useCallback(() => handleOpenEdit(), [handleOpenEdit]);

  const handleOnlineModalLoadFail = useCallback(() => {
    setNotifsOpen(false);
    setCommunityOpen(false);
    setQuotesOpen(false);
    showToast(OFFLINE_MSG, 'error');
  }, []);

  return (
    <div className="app-container">
      <SpeedInsights />
      <input ref={galleryInputRef} type="file" accept="image/*" hidden onChange={handleAddMediaLayer} />
      <input ref={adpInputRef} type="file" accept=".adp,.zip" hidden onChange={handleImportAdp} />
      <input ref={backupInputRef} type="file" accept=".zip" hidden onChange={handleRestoreFileChange} />

      {shapeBuilderOpen ? (
        <Suspense fallback={<ModalLoadingFallback />}>
          <InlineShapeStudio
            canvasRef={canvasRef}
            canvasSize={canvasSize}
            bgConfig={bgConfig}
            layers={layers}
            watermark={watermark}
            gridOn={gridOn}
            setGridOn={setGridOn}
            magnetOn={magnetOn}
            setMagnetOn={setMagnetOn}
            zoomMode={zoomMode}
            setZoomMode={setZoomMode}
            zoom={zoom}
            setZoom={setZoom}
            pan={pan}
            setPan={setPan}
            onClose={() => { setZoomMode(false); setShapeBuilderOpen(false); }}
            onAddToCanvas={handleAddCustomShape}
            onSaveAndAdd={handleSaveAndAddCustomShape}
          />
        </Suspense>
      ) : (
        <>
          <TopBar
            onAddText={handleAddText}
            onAddSticker={handleOpenShapesTab}
            onOpenShapes={handleOpenShapesTab}
            onStartDrawing={handleStartDrawingMode}
            onAddGalleryPhoto={handleClickGallery}
            onOpenQuotes={handleOpenQuotesModal}
            unreadNotifCount={unreadNotifCount}
            hasUpdateAlert={swUpdateAvailable}
            onOpenNotifications={handleOpenNotifications}
            onManualOfflineSync={handleManualOfflineSync}
            onExportAdp={handleExportAdp}
            onSaveImage={handleOpenSaveModal}
            onSaveDraft={handleOpenSaveDraft}
            onOpenDrafts={handleOpenDraftsModal}
            onFullscreenPreview={handleOpenFullscreen}
            onOpenAdp={handleClickOpenAdp}
            onBackupData={handleBackupData}
            onRestoreData={handleClickRestore}
            backupBusy={backupBusy}
            autoSaveEnabled={autoSaveEnabled}
            onToggleAutoSave={handleToggleAutoSave}
            watermarkEnabled={watermark.enabled}
            canInstallApp={canInstall}
            onInstallApp={handleInstallAction}
            onOpenWatermark={handleOpenWatermarkModal}
            onEditSelected={handleEditFromTop}
            onDeleteSelected={handleDeleteSelected}
            onUndo={handleUndo}
            canUndo={history.length > 0 || hasPendingHistory}
            onRedo={handleRedo}
            canRedo={future.length > 0}
            zoomMode={zoomMode}
            onToggleZoomMode={handleToggleZoom}
            isZoomed={isZoomed}
            gridOn={gridOn}
            setGridOn={setGridOn}
            magnetOn={magnetOn}
            setMagnetOn={setMagnetOn}
            layersCount={layers.length}
            onToggleLayers={handleToggleLayersDrawer}
            hasSelection={!!selectedLayer}
            canEdit={selectedLayer?.type === 'text'}
          />

          <CanvasArea
            canvasRef={canvasRef}
            canvasSize={canvasSize}
            bgConfig={bgConfig}
            layers={layers}
            selectedId={selectedId}
            setSelectedId={handleSelectLayer}
            updateLayer={updateLayer}
            onBatchUpdateLayers={handleBatchUpdateLayers}
            groupIds={groupIds}
            onExitGroupMove={handleExitGroupMove}
            onDoubleClickText={handleOpenEdit}
            gridOn={gridOn}
            magnetOn={magnetOn}
            drawMode={drawMode}
            onFinishDrawing={handleFinishDrawing}
            onCancelDrawing={handleCancelDrawingMode}
            watermark={watermark}
            zoomMode={zoomMode}
            onExitZoomMode={handleExitZoom}
            zoom={zoom}
            setZoom={setZoom}
            pan={pan}
            setPan={setPan}
          />

          <MiddleStrip
            activeTab={activeTab}
            themes={defaultThemes}
            drafts={drafts}
            onOpenDrafts={handleOpenDraftsModal}
            onApplyTheme={handleApplyTheme}
            selectedLayer={selectedLayer}
            updateLayer={updateLayer}
            onAddShape={handleAddShape}
            onAddCustomShape={handleAddCustomShape}
            onOpenShapeBuilder={() => { setZoomMode(false); setGroupIds([]); setShapeBuilderOpen(true); }}
            userCustomShapes={userCustomShapes}
            onDeleteCustomShape={handleDeleteCustomShape}
            onAddText={handleAddText}
            onCopyLayer={handleCopyLayer}
            onMoveLayer={handleMoveLayer}
            onDeleteSelected={handleDeleteSelected}
            onOpenLayerCrop={handleOpenLayerCrop}
            onOpenLayerEraser={handleOpenLayerEraser}
            copiedStyle={copiedStyle}
            onCopyStyle={handleCopyStyle}
            onPasteStyle={handlePasteStyle}
            onAddStickerUrl={handleAddStickerUrl}
            bgConfig={bgConfig}
            setBgConfig={setBgConfig}
            canvasSize={canvasSize}
            setCanvasSize={setCanvasSize}
            onOpenCropModal={() => setCropModalOpen(true)}
            onRequestDelete={requestDelete}
            onUploadBg={handleUploadBg}
          />

          <BottomNav activeTab={activeTab} setActiveTab={handleTabChange} />
        </>
      )}

      <Suspense fallback={<ModalLoadingFallback />}>
        {draftsModalOpen && (
          <DraftsModal open={draftsModalOpen} drafts={drafts} onClose={() => setDraftsModalOpen(false)} onSaveCurrent={handleOpenSaveDraft} onOpenDraft={handleRequestOpenDraft} onDeleteDraft={handleDeleteDraft} />
        )}
        {watermarkModalOpen && (
          <WatermarkModal config={watermark} onClose={() => setWatermarkModalOpen(false)} onSave={handleSaveWatermark} onCaptureCanvasDesign={handleCaptureCanvasDesign} />
        )}
        {layerEraserTarget && (
          <ImageEraserModal
            imageSrc={layerEraserTarget.src}
            rawSrc={layerEraserTarget.rawSrc}
            onCancel={() => setLayerEraserTarget(null)}
            onApply={(erasedUrl) => {
              const erasedBlob = dataUrlToBlobUrl(erasedUrl);
              updateLayer(layerEraserTarget.id, { src: erasedBlob, rawSrc: erasedBlob, eraseColorEnabled: false });
              setLayerEraserTarget(null);
            }}
          />
        )}
        {exportModal && (
          <ExportModal open={exportModal} onClose={() => setExportModal(false)} canvasSize={canvasSize} exportName={exportName} setExportName={setExportName} exportFormat={exportFormat} setExportFormat={setExportFormat} exportScale={exportScale} setExportScale={setExportScale} exportQuality={exportQuality} setExportQuality={setExportQuality} exporting={exporting} bgTransparent={!!bgConfig.transparent} onConfirm={handleConfirmSaveImage} />
        )}
        {cropModalOpen && (bgConfig.rawImageSrc || bgConfig.imageSrc) && (
          <BgCropModal
            imageSrc={bgConfig.rawImageSrc || bgConfig.imageSrc}
            canvasSize={canvasSize}
            initialCrop={bgConfig.bgCrop || null}
            onCancel={() => setCropModalOpen(false)}
            onApply={(croppedSrc, nextSize, cropMeta) => {
              const mainRaw = bgConfig.rawImageSrc || bgConfig.imageSrc;
              setBgConfig({
                ...bgConfig,
                useImage: true,
                transparent: false,
                rawImageSrc: mainRaw,
                bgCrop: cropMeta || null,
                imageSrc: dataUrlToBlobUrl(croppedSrc)
              });
              if (nextSize) setCanvasSize(nextSize);
              setCropModalOpen(false);
            }}
          />
        )}
        {layerCropSrc && (
          <BgCropModal
            imageSrc={layerCropSrc.src}
            onCancel={() => setLayerCropSrc(null)}
            onApply={(croppedSrc) => {
              const target = layers.find((l) => l.id === layerCropSrc.id);
              if (target) {
                const croppedBlob = dataUrlToBlobUrl(croppedSrc);
                const patch = { src: croppedBlob, rawSrc: croppedBlob, height: null, eraseColorEnabled: false };
                if (layerCropSrc.wasShape) {
                  patch.type = 'image'; patch.label = 'Cropped Shape'; patch.strokeEnabled = false; patch.customShape = null;
                }
                updateLayer(target.id, patch);
              }
              setLayerCropSrc(null);
            }}
          />
        )}
        {fullscreenView && (
          <FullscreenModal open={fullscreenView} onClose={() => setFullscreenView(false)} boxW={canvasRef.current?.clientWidth || previewW} boxH={canvasRef.current?.clientHeight || previewH} bgConfig={bgConfig} layers={layers} watermark={watermark} />
        )}
        {layersModal && (
          <LayerDrawer
            open={layersModal}
            onClose={() => setLayersModal(false)}
            layers={layers}
            selectedId={selectedId}
            onSelectLayer={handleSelectLayer}
            onUpdateLayer={updateLayer}
            onEditText={handleOpenEdit}
            onDuplicateLayer={handleCopyLayer}
            onDeleteLayer={(l, title) => requestDelete(`Delete "${title.slice(0, 25)}"?`, () => { setLayers((prev) => prev.filter((item) => item.id !== l.id)); if (selectedId === l.id) setSelectedId(null); })}
            onReorderLayers={setLayers}
            onMergeLayers={handleMergeLayers}
            onStartGroupMove={(ids) => { setSelectedId(null); setGroupIds(ids); }}
            onMultiDelete={handleMultiDelete}
            onMultiLock={handleMultiLock}
            onMultiToggleVisible={handleMultiToggleVisible}
          />
        )}
      </Suspense>

      <OnlineModalBoundary resetKey={`${notifsOpen}-${communityOpen}-${quotesOpen}`} onFail={handleOnlineModalLoadFail}>
        <Suspense fallback={<ModalLoadingFallback />}>
          {notifsOpen && (
            <NotificationsModal
              open={notifsOpen}
              onClose={() => setNotifsOpen(false)}
              user={onlineUser}
              notifications={notifications}
              loading={notifsLoading}
              swUpdateAvailable={swUpdateAvailable}
              onRefresh={() => { checkLiveVersionUpdate(); refreshNotifications(true, false); }}
              onPublishNotification={handlePublishNotification}
              onDeleteNotification={handleDeleteNotification}
            />
          )}
          {communityOpen && (
            <CommunityModal open={communityOpen} onClose={() => setCommunityOpen(false)} user={onlineUser} userCustomShapes={userCustomShapes} onExportCurrentThemeBlob={handleExportCurrentThemeBlob} onImportCommunityAsset={handleImportCommunityAsset} />
          )}
          {quotesOpen && (
            <QuotesModal open={quotesOpen} onClose={() => setQuotesOpen(false)} user={onlineUser} onUseQuote={handleUseCommunityQuote} />
          )}
        </Suspense>
      </OnlineModalBoundary>

      {draftNameModal && (
        <div className="modal-backdrop" style={{ zIndex: 225 }} onClick={() => { if (!savingDraft) { pendingAfterDraftRef.current = null; setDraftNameModal(false); } }}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h4 style={{ marginBottom: 6 }}>Save Draft</h4>
            <input type="text" autoFocus className="modal-textarea" style={{ marginTop: 6, marginBottom: 12, padding: '8px 10px', fontSize: 13 }} value={draftNameValue} onChange={(e) => setDraftNameValue(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') handleConfirmSaveDraft(false); }} placeholder="Draft name..." />
            <div className="modal-actions" style={{ flexWrap: 'wrap' }}>
              <button className="btn-secondary" disabled={savingDraft} onClick={() => { pendingAfterDraftRef.current = null; setDraftNameModal(false); }}>Cancel</button>
              {activeDraftId && <button className="btn-secondary" style={{ borderColor: '#38bdf8', color: '#38bdf8' }} disabled={savingDraft} onClick={() => handleConfirmSaveDraft(true)}>Save New</button>}
              <button className="btn-primary" style={{ background: '#0284c7' }} disabled={savingDraft} onClick={() => handleConfirmSaveDraft(false)}>{savingDraft ? 'Saving...' : activeDraftId ? 'Update Draft' : 'Save Draft'}</button>
            </div>
          </div>
        </div>
      )}

      {confirmDraftSwitch && (
        <div className="modal-backdrop" style={{ zIndex: 230 }} onClick={() => setConfirmDraftSwitch(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h4 style={{ marginBottom: 6, color: '#fbbf24' }}>Replace Current Design?</h4>
            <p style={{ fontSize: 13, color: '#cbd5e1', lineHeight: 1.5, marginBottom: 14 }}>Opening "{confirmDraftSwitch.title}" will replace your current running theme and canvas design.</p>
            <div className="modal-actions" style={{ flexWrap: 'wrap' }}>
              <button className="btn-secondary" onClick={() => setConfirmDraftSwitch(null)}>Cancel</button>
              <button className="btn-secondary" style={{ borderColor: '#38bdf8', color: '#38bdf8' }} onClick={() => runConfirmedDraftSwitch(true)}>Save as Draft</button>
              <button className="btn-primary" style={{ background: '#0284c7' }} onClick={() => runConfirmedDraftSwitch(false)}>Open Draft</button>
            </div>
          </div>
        </div>
      )}

      {adpNameModal && (
        <div className="modal-backdrop" style={{ zIndex: 235 }} onClick={() => { adpNameModal.resolve(false); setAdpNameModal(null); }}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h4 style={{ marginBottom: 6 }}>Save Theme (.adp)</h4>
            <input type="text" autoFocus className="modal-textarea" style={{ marginTop: 6, marginBottom: 12, padding: '8px 10px', fontSize: 13 }} value={adpNameDraft} onChange={(e) => setAdpNameDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') confirmExportAdp(); }} placeholder="Theme name..." />
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => { adpNameModal.resolve(false); setAdpNameModal(null); }}>Cancel</button>
              <button className="btn-primary" style={{ background: '#0284c7' }} onClick={confirmExportAdp}>Save .adp</button>
            </div>
          </div>
        </div>
      )}

      {confirmDialog && (
        <div className="modal-backdrop" style={{ zIndex: 235 }} onClick={() => { confirmDialog.onCancel?.(); setConfirmDialog(null); }}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h4 style={{ marginBottom: 6, color: confirmDialog.confirmColor === '#e11d48' ? '#fda4af' : '#38bdf8' }}>{confirmDialog.title || 'Confirm'}</h4>
            <p style={{ fontSize: 13, color: '#cbd5e1', lineHeight: 1.5, marginBottom: 14 }}>{confirmDialog.message}</p>
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => { confirmDialog.onCancel?.(); setConfirmDialog(null); }}>Cancel</button>
              <button className="btn-primary" style={{ background: confirmDialog.confirmColor || '#0284c7' }} onClick={async () => { const fn = confirmDialog.onConfirm; setConfirmDialog(null); await fn?.(); }}>{confirmDialog.confirmLabel || 'OK'}</button>
            </div>
          </div>
        </div>
      )}

      {recoveryData && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <h4 style={{ marginBottom: 6 }}>Auto-Saved Project Found</h4>
            <p style={{ fontSize: 13, color: '#cbd5e1', lineHeight: 1.5, marginBottom: 14 }}>Resume your previous unsaved design?</p>
            <div className="modal-actions">
              <button className="btn-secondary" onClick={handleDeclineRecovery}>Start Fresh</button>
              <button className="btn-primary" style={{ background: '#0284c7' }} onClick={handleAcceptRecovery}>Resume</button>
            </div>
          </div>
        </div>
      )}

      {confirmThemeSwitch && (
        <div className="modal-backdrop" onClick={() => setConfirmThemeSwitch(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h4 style={{ marginBottom: 6 }}>Replace Current Project?</h4>
            <p style={{ fontSize: 13, color: '#cbd5e1', lineHeight: 1.5, marginBottom: 14 }}>Loading a new theme will replace the current canvas.</p>
            <div className="modal-actions" style={{ flexWrap: 'wrap' }}>
              <button className="btn-secondary" onClick={() => setConfirmThemeSwitch(null)}>Cancel</button>
              <button className="btn-secondary" style={{ borderColor: '#38bdf8', color: '#38bdf8' }} onClick={() => runConfirmedSwitch(true)}>Save as Draft</button>
              <button className="btn-primary" style={{ background: '#0284c7' }} onClick={() => runConfirmedSwitch(false)}>Load Theme</button>
            </div>
          </div>
        </div>
      )}

      {editModal && (
        <div className="modal-backdrop" onClick={() => setEditModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h4>Edit Text</h4>
            <textarea rows={4} className="modal-textarea" value={editValue} onChange={(e) => setEditValue(e.target.value)} />
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setEditModal(false)}>Cancel</button>
              <button className="btn-primary" onClick={handleSaveEdit}>Save</button>
            </div>
          </div>
        </div>
      )}

      {bootSplash !== 'gone' && (
        <div className={`boot-splash ${bootSplash === 'hiding' ? 'hiding' : ''}`}>
          <div className="boot-icon-wrap">
            <div className="boot-ring-spin" />
            <div className="boot-icon-core">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path className="boot-pen-draw" d="M12 19l7-7 3 3-7 7-3-3z" />
                <path className="boot-pen-draw" d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" />
                <path d="M2 2l7.586 7.586" stroke="#fda4af" />
                <circle cx="11" cy="11" r="2" fill="#fda4af" stroke="none" />
              </svg>
            </div>
          </div>
          <div className="boot-write-wrap">
            <div className="boot-write-bn">আদনান ডাইরি</div>
            <div className="boot-write-line" />
            <div className="boot-write-en">Aᴅɴꫝɴ&apos;s Dɪᴀʀʏ</div>
          </div>
          <div className="boot-bar-track"><div className="boot-bar-fill" /></div>
          <div style={{ fontSize: 11, color: '#94a3b8' }}>Preparing studio...</div>
        </div>
      )}

      {(offlineSync.active || readyNotice) && (
        <div className="offline-sync-pill" style={{ maxWidth: '92vw' }}>
          {offlineSync.active ? (
            <>
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {offlineSync.percent}% • {offlineSync.label || 'Caching'}{offlineSync.total > 0 ? ` (${offlineSync.doneCount}/${offlineSync.total})` : ''}
              </span>
              <div className="offline-mini-bar">
                <div className="offline-mini-fill" style={{ width: `${offlineSync.percent}%` }} />
              </div>
            </>
          ) : (
            <span style={{ color: '#4ade80' }}>Offline Ready (100%)</span>
          )}
        </div>
      )}

      {installModalVisible && (
        <div className="modal-backdrop" style={{ zIndex: 260 }} onClick={() => { markInstallPopupDismissed(); setInstallPopupOpen(false); }}>
          <div className="install-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
              <div className="install-badge"><span style={{ fontSize: 18, fontWeight: 900 }}>A</span></div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 15, fontWeight: 800, color: '#f8fafc' }}>Install Adnan's Diary</div>
                <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>Fast offline editor &amp; full-screen app experience</div>
              </div>
            </div>
            {isIosBrowser() && !canInstall && (
              <div style={{ fontSize: 11, color: '#bae6fd', background: 'rgba(56, 189, 248, 0.12)', border: '1px solid rgba(56, 189, 248, 0.3)', borderRadius: 10, padding: '8px 10px', marginBottom: 12 }}>
                Tap Share button in Safari, then select Add to Home Screen.
              </div>
            )}
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => { markInstallPopupDismissed(); setInstallPopupOpen(false); }}>Not Now</button>
              <button className="btn-primary" style={{ background: '#0284c7' }} onClick={handleInstallAction}>{canInstall ? 'Install App' : 'Got It'}</button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className={`app-toast is-${toast.tone || 'info'}`}>{toast.message}</div>}
    </div>
  );
}
