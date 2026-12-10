const USER_TASTE_KEY = 'adnans_user_taste_v13';
const USER_TASTE_IDB_URL = 'indexeddb://adnans-user-taste-v13';

const INPUT_DIM = 112;
const OUTPUT_DIM = 56;

let tfPromise = null;
let cachedTf = null;
let userModelPromise = null;
let cachedUserModel = null;

async function getTf() {
  if (cachedTf) return cachedTf;
  if (!tfPromise) {
    tfPromise = import('@tensorflow/tfjs').then(async (tf) => {
      await tf.ready();
      cachedTf = tf;
      return tf;
    });
  }
  return tfPromise;
}

export function loadUserTasteSamples() {
  try {
    const raw = localStorage.getItem(USER_TASTE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveUserTasteSamples(list) {
  try {
    localStorage.setItem(USER_TASTE_KEY, JSON.stringify(list.slice(-120)));
  } catch {}
}

export function getUserTasteStats() {
  const list = loadUserTasteSamples();
  let likes = 0;
  let dislikes = 0;
  for (const s of list) {
    if (s?.score >= 0.5) likes++;
    else dislikes++;
  }
  return { total: list.length, likes, dislikes };
}

function createFreshUserTasteModel(tf) {
  const inX = tf.input({ shape: [INPUT_DIM], name: 'u_ctx' });
  const inDes = tf.input({ shape: [OUTPUT_DIM], name: 'u_des' });

  const xH = tf.layers
    .dense({
      units: 28,
      activation: 'elu',
      kernelRegularizer: tf.regularizers.l2({ l2: 4e-4 })
    })
    .apply(inX);
  const dH = tf.layers
    .dense({
      units: 28,
      activation: 'elu',
      kernelRegularizer: tf.regularizers.l2({ l2: 4e-4 })
    })
    .apply(inDes);

  const merged = tf.layers.concatenate().apply([xH, dH]);
  const hidden = tf.layers
    .dense({
      units: 24,
      activation: 'elu',
      kernelRegularizer: tf.regularizers.l2({ l2: 4e-4 })
    })
    .apply(merged);
  const drop = tf.layers.dropout({ rate: 0.12 }).apply(hidden);
  const score = tf.layers.dense({ units: 1, activation: 'sigmoid' }).apply(drop);

  const model = tf.model({ inputs: [inX, inDes], outputs: score });
  model.compile({
    optimizer: tf.train.adam(0.003),
    loss: 'binaryCrossentropy'
  });
  return model;
}

async function trainUserTasteModel(tf, model, samples = []) {
  const valid = samples.filter(
    (s) =>
      Array.isArray(s?.x) &&
      s.x.length === INPUT_DIM &&
      Array.isArray(s?.y) &&
      s.y.length === OUTPUT_DIM &&
      typeof s?.score === 'number'
  );
  if (!valid.length) return 0;

  const epochs = valid.length < 3 ? 12 : Math.min(40, 16 + valid.length);
  const xs = tf.tensor2d(valid.map((d) => d.x), [valid.length, INPUT_DIM]);
  const ysDes = tf.tensor2d(valid.map((d) => d.y), [valid.length, OUTPUT_DIM]);
  const ys = tf.tensor2d(valid.map((d) => [d.score]), [valid.length, 1]);

  let finalLoss = 0;
  try {
    const hist = await model.fit([xs, ysDes], ys, {
      epochs,
      batchSize: Math.min(10, valid.length),
      shuffle: true,
      verbose: 0
    });
    const losses = hist?.history?.loss;
    if (Array.isArray(losses) && losses.length) {
      finalLoss = losses[losses.length - 1];
    }
  } finally {
    xs.dispose();
    ysDes.dispose();
    ys.dispose();
  }
  return finalLoss;
}

async function ensureUserTasteModel() {
  if (cachedUserModel) return cachedUserModel;
  if (userModelPromise) return userModelPromise;

  userModelPromise = (async () => {
    const tf = await getTf();
    const samples = loadUserTasteSamples();
    let model = null;

    if (samples.length >= 1) {
      try {
        model = await tf.loadLayersModel(USER_TASTE_IDB_URL);
        model.compile({ optimizer: tf.train.adam(0.003), loss: 'binaryCrossentropy' });
      } catch {
        model = createFreshUserTasteModel(tf);
        await trainUserTasteModel(tf, model, samples);
        try {
          await model.save(USER_TASTE_IDB_URL);
        } catch {}
      }
    } else {
      model = createFreshUserTasteModel(tf);
    }

    cachedUserModel = model;
    return model;
  })();

  return userModelPromise;
}

export async function recordUserTasteFeedback({ xVec, rawVector, liked }) {
  if (!Array.isArray(xVec) || xVec.length !== INPUT_DIM) {
    throw new Error('Invalid feature vector');
  }
  if (!Array.isArray(rawVector) || rawVector.length !== OUTPUT_DIM) {
    throw new Error('Invalid design vector');
  }

  const tf = await getTf();
  const model = await ensureUserTasteModel();

  const samples = loadUserTasteSamples();
  samples.push({
    x: xVec,
    y: rawVector,
    score: liked ? 1 : 0,
    at: Date.now()
  });
  saveUserTasteSamples(samples);

  await trainUserTasteModel(tf, model, samples);
  try {
    await model.save(USER_TASTE_IDB_URL);
  } catch {}

  return getUserTasteStats();
}

export async function scoreCandidatesWithUserTaste(xVec, candidates) {
  const samples = loadUserTasteSamples();
  if (!samples.length || !Array.isArray(candidates) || !candidates.length) {
    return null;
  }

  const tf = await getTf();
  const model = await ensureUserTasteModel();

  return tf.tidy(() => {
    const n = candidates.length;
    const xBatch = tf.tensor2d(new Array(n).fill(xVec), [n, INPUT_DIM]);
    const desBatch = tf.tensor2d(candidates, [n, OUTPUT_DIM]);
    const scores = model.predict([xBatch, desBatch]);
    return Array.from(scores.dataSync());
  });
}

export async function resetUserTasteProfile() {
  const tf = await getTf();
  try {
    localStorage.removeItem(USER_TASTE_KEY);
  } catch {}
  try {
    await tf.io.removeModel(USER_TASTE_IDB_URL);
  } catch {}

  const model = createFreshUserTasteModel(tf);
  cachedUserModel = model;
  userModelPromise = Promise.resolve(model);
  return getUserTasteStats();
}

export function exportUserTasteJson() {
  const samples = loadUserTasteSamples();
  const content = JSON.stringify({ version: 'v13-user-taste', samples }, null, 2);
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'adnans_user_taste_v13.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
  return samples.length;
}
