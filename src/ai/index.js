import { analyzeCanvasVision } from './visionAnalyzer';
import { getFontDnaCatalog, pickBestMatchingFont } from './fontVisionAnalyzer';
import {
  applyOwnerDatasetFromRemote,
  extractFeatureVectorForDesign,
  generateExploratoryPrediction,
  getCriticStats,
  hasTrainedModelData,
  predictDesignWithNN,
  rejectDesignForCritic,
  trainNeuralWithCurrentDesign
} from './neuralEngine';
import {
  exportUserTasteJson,
  getUserTasteStats,
  recordUserTasteFeedback,
  resetUserTasteProfile
} from './userTasteEngine';
import { applyNeuralDesignToLayers, buildNeuralBgPatch } from './layoutEngine';
import { loadOwnerDbFromFirebase } from './firebaseAiSync';
import { isFirebaseReady } from '../online/firebaseConfig';
import { analyzeDesign } from '../utils/designCoach';

let triedRemoteSync = false;

async function syncOwnerModelIfNeeded() {
  if (triedRemoteSync || hasTrainedModelData() || !isFirebaseReady()) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  triedRemoteSync = true;
  try {
    const remoteData = await loadOwnerDbFromFirebase();
    if (remoteData) {
      await applyOwnerDatasetFromRemote(remoteData);
    }
  } catch {}
}

export async function runAiDesignCoach({
  bgConfig,
  layers = [],
  canvasSize = { width: 1080, height: 1080 }
}) {
  await syncOwnerModelIfNeeded();

  const [vision, fontDnaMap] = await Promise.all([
    analyzeCanvasVision(bgConfig, canvasSize, layers),
    getFontDnaCatalog()
  ]);

  const isTrained = hasTrainedModelData();
  const nnPrediction = await predictDesignWithNN({ vision, layers, includeUserTaste: true });
  const health = analyzeDesign({ bgConfig, layers });

  const unlockedTexts = layers.filter(
    (l) => l.visible !== false && !l.locked && l.type === 'text'
  );
  const headText = [...unlockedTexts].sort((a, b) => a.y - b.y)[0]?.text || '';
  const predictedFont =
    nnPrediction && unlockedTexts.length
      ? pickBestMatchingFont(fontDnaMap, nnPrediction.headFontStyle, {
          needBangla: /[\u0980-\u09FF]/.test(headText),
          rankIndex: 0
        })
      : null;

  return {
    bgSummary: vision.transparent
      ? 'Transparent Canvas'
      : vision.isDark
      ? 'Dark Backdrop'
      : 'Light Backdrop',
    genreLabel: unlockedTexts.length >= 2 ? 'Headline + Subtext' : 'Single Text',
    zoneLabel: nnPrediction
      ? `(${Math.round(nnPrediction.headX)}%, ${Math.round(nnPrediction.headY)}%)`
      : 'Ready',
    palette: vision.palette || [],
    health,
    criticStats: getCriticStats(),
    userTasteStats: getUserTasteStats(),
    hasUnlockedText: unlockedTexts.length > 0,
    isTrained,
    predictedFont,
    fontCount: fontDnaMap?.size || 0,
    nnContext: { vision, bgConfig },
    nnPrediction,
    nextBg: buildNeuralBgPatch(bgConfig, nnPrediction),
    applyNeuralDesign: (curLayers, variantIndex = 0, mode = 'all', addAccents = false) =>
      applyNeuralDesignToLayers({
        curLayers,
        vision,
        nnPrediction,
        fontDnaMap,
        variantIndex,
        mode,
        addAccents
      })
  };
}

export async function generateAiReviewCandidate({
  bgConfig,
  layers = [],
  canvasSize = { width: 1080, height: 1080 },
  rejectedVectors = [],
  includeUserTaste = true,
  explore = true,
  addAccents = false
}) {
  await syncOwnerModelIfNeeded();

  const [vision, fontDnaMap] = await Promise.all([
    analyzeCanvasVision(bgConfig, canvasSize, layers),
    getFontDnaCatalog()
  ]);

  let pred = null;
  if (!explore) {
    pred = await predictDesignWithNN({ vision, layers, includeUserTaste });
  }
  if (!pred) {
    pred = await generateExploratoryPrediction({
      vision,
      layers,
      rejectedVectors,
      includeUserTaste
    });
  }

  const nextLayers = applyNeuralDesignToLayers({
    curLayers: layers,
    vision,
    nnPrediction: pred,
    fontDnaMap,
    variantIndex: 0,
    mode: 'all',
    addAccents
  });

  const nextBg = buildNeuralBgPatch(bgConfig, pred);

  return {
    prediction: pred,
    nextLayers,
    nextBg
  };
}

export async function approveAndTrainReviewDesign({
  bgConfig,
  layers = [],
  canvasSize = { width: 1080, height: 1080 }
}) {
  const vision = await analyzeCanvasVision(bgConfig, canvasSize, layers);
  return trainNeuralWithCurrentDesign({ vision, layers, bgConfig });
}

export async function rejectAndTrainReviewDesign({
  bgConfig,
  layers = [],
  canvasSize = { width: 1080, height: 1080 },
  rawVector
}) {
  const vision = await analyzeCanvasVision(bgConfig, canvasSize, layers);
  return rejectDesignForCritic({ vision, layers, rawVector });
}

export async function recordUserDesignFeedback({
  bgConfig,
  layers = [],
  canvasSize = { width: 1080, height: 1080 },
  rawVector,
  liked
}) {
  const vision = await analyzeCanvasVision(bgConfig, canvasSize, layers);
  const xVec = await extractFeatureVectorForDesign({ vision, layers });
  return recordUserTasteFeedback({ xVec, rawVector, liked });
}

export function getUserPersonalStats() {
  return getUserTasteStats();
}

export function resetUserPersonalTaste() {
  return resetUserTasteProfile();
}

export function exportUserPersonalTaste() {
  return exportUserTasteJson();
}
