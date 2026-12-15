/**
 * MOTOR DE VISÃO LOCAL DO MODO FOCO (MediaPipe Face Landmarker)
 * - Processamento 100% local no navegador (WASM / WebGL), zero envio de vídeo.
 * - Suporte a 2 monitores (zona horizontal configurável/calibrável) e modo PC + Caderno.
 */

const MEDIAPIPE_BUNDLE_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/vision_bundle.mjs';
const MEDIAPIPE_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm';
const FACE_LANDMARKER_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

const RAD_TO_DEG = 180 / Math.PI;

/**
 * Extrai { yaw, pitch, roll } em graus a partir do resultado do FaceLandmarker.
 * Convenção:
 * - yaw < 0 / > 0: cabeça virada horizontalmente (esquerda/direita)
 * - pitch < 0: cabeça inclinada para baixo (olhando para mesa/caderno/celular)
 */
export function extractHeadPose(result) {
  if (!result) return { yaw: 0, pitch: 0, roll: 0, source: 'none' };

  const matrixObj = result.facialTransformationMatrixes && result.facialTransformationMatrixes[0];
  const m = matrixObj && (matrixObj.data || (Array.isArray(matrixObj) ? matrixObj : null));

  if (m && m.length >= 16) {
    // Detecta column-major vs row-major comparando o componente Z de translação
    const columnMajor = Math.abs(m[14]) >= Math.abs(m[11]);
    const r02 = columnMajor ? m[8] : m[2];
    const r12 = columnMajor ? m[9] : m[6];
    const r22 = m[10];
    const r10 = columnMajor ? m[1] : m[4];
    const r00 = m[0];

    const yaw = Math.atan2(r02, r22) * RAD_TO_DEG;
    const pitch = Math.atan2(r12, Math.hypot(r02, r22)) * RAD_TO_DEG;
    const roll = Math.atan2(r10, r00) * RAD_TO_DEG;

    if (Number.isFinite(yaw) && Number.isFinite(pitch) && Number.isFinite(roll)) {
      return { yaw, pitch, roll, source: 'matrix' };
    }
  }

  const lm = result.faceLandmarks && result.faceLandmarks[0];
  if (lm && lm.length > 454) {
    const nose = lm[1];
    const leftCheek = lm[234];
    const rightCheek = lm[454];
    const forehead = lm[10];
    const chin = lm[152];

    if (nose && leftCheek && rightCheek && forehead && chin) {
      const dx = Math.max(Math.abs(rightCheek.x - leftCheek.x), 1e-4);
      const dy = Math.max(chin.y - forehead.y, 1e-4);

      const yaw = Math.atan2(-(rightCheek.z - leftCheek.z), dx) * RAD_TO_DEG;
      const pitch = -Math.atan2(chin.z - forehead.z, dy) * RAD_TO_DEG;
      const roll = Math.atan2(rightCheek.y - leftCheek.y, dx) * RAD_TO_DEG;

      return { yaw, pitch, roll, source: 'landmarks' };
    }
  }

  return { yaw: 0, pitch: 0, roll: 0, source: 'none' };
}

/**
 * Extrai pontuação média de fechamento dos olhos (0 = abertos, 1 = fechados).
 */
export function extractBlinkScore(result) {
  const cats = result && result.faceBlendshapes && result.faceBlendshapes[0] && result.faceBlendshapes[0].categories;
  if (!Array.isArray(cats) || cats.length === 0) return 0;

  let left = null;
  let right = null;
  for (let i = 0; i < cats.length; i++) {
    const c = cats[i];
    if (c.categoryName === 'eyeBlinkLeft') left = Number(c.score) || 0;
    else if (c.categoryName === 'eyeBlinkRight') right = Number(c.score) || 0;
  }

  if (left !== null && right !== null) return (left + right) / 2;
  if (left !== null) return left;
  if (right !== null) return right;
  return 0;
}

/**
 * Calcula a faixa horizontal [yawMin, yawMax] válida conforme 1 ou 2 monitores e calibração.
 */
export function computeYawBounds(config = {}) {
  const cal = config.calibration || {};
  const dualMonitor = config.dualMonitor !== false;
  const margin = 16;

  if (cal.yaw1 != null && dualMonitor && cal.yaw2 != null) {
    return {
      yawMin: Math.min(cal.yaw1, cal.yaw2) - margin,
      yawMax: Math.max(cal.yaw1, cal.yaw2) + margin,
    };
  }

  const halfSpan = dualMonitor ? 38 : 22;
  const center = cal.yaw1 != null ? cal.yaw1 : 0;
  return {
    yawMin: center - halfSpan,
    yawMax: center + halfSpan,
  };
}

/**
 * Avalia um sample de visão usando suavização EMA e regras de 2 monitores / modo caderno.
 */
export function evaluateVisionSample(sample, config = {}, trackerState = {}, dtMs = 200) {
  const dt = Math.max(0, Number(dtMs) || 0);
  const alpha = 0.35;
  const cal = config.calibration || {};
  const studyMode = config.studyMode === 'pc' ? 'pc' : 'caderno';
  const { yawMin, yawMax } = computeYawBounds(config);
  const pitchBaseline = cal.pitch != null ? cal.pitch : 0;
  const pitchDownLimit = pitchBaseline - 20;

  if (!sample || !sample.facePresent) {
    trackerState.eyesClosedMs = 0;
    return {
      status: 'issue',
      reason: 'absent',
      label: 'Ausente da mesa',
      yaw: trackerState.emaYaw ?? 0,
      pitch: trackerState.emaPitch ?? 0,
      blink: 0,
      yawMin,
      yawMax,
      isLookingDown: false,
    };
  }

  const rawYaw = Number(sample.yaw) || 0;
  const rawPitch = Number(sample.pitch) || 0;
  const rawBlink = Math.max(0, Math.min(1, Number(sample.blink) || 0));

  trackerState.emaYaw = trackerState.emaYaw == null
    ? rawYaw
    : trackerState.emaYaw + alpha * (rawYaw - trackerState.emaYaw);
  trackerState.emaPitch = trackerState.emaPitch == null
    ? rawPitch
    : trackerState.emaPitch + alpha * (rawPitch - trackerState.emaPitch);
  trackerState.emaBlink = trackerState.emaBlink == null
    ? rawBlink
    : trackerState.emaBlink + alpha * (rawBlink - trackerState.emaBlink);

  const yaw = trackerState.emaYaw;
  const pitch = trackerState.emaPitch;
  const blink = trackerState.emaBlink;
  const isLookingDown = pitch < pitchDownLimit;

  if (yaw < yawMin || yaw > yawMax) {
    trackerState.eyesClosedMs = 0;
    return {
      status: 'issue',
      reason: 'looking_away',
      label: 'Fora dos monitores',
      yaw,
      pitch,
      blink,
      yawMin,
      yawMax,
      isLookingDown,
    };
  }

  if (isLookingDown && studyMode === 'pc') {
    trackerState.eyesClosedMs = 0;
    return {
      status: 'issue',
      reason: 'looking_down',
      label: 'Olhando para baixo',
      yaw,
      pitch,
      blink,
      yawMin,
      yawMax,
      isLookingDown,
    };
  }

  const blinkThreshold = (isLookingDown && studyMode === 'caderno') ? 0.80 : 0.58;
  const drowsyHoldMs = (isLookingDown && studyMode === 'caderno') ? 4500 : 2500;

  if (blink >= blinkThreshold) {
    trackerState.eyesClosedMs = (trackerState.eyesClosedMs || 0) + dt;
  } else {
    trackerState.eyesClosedMs = Math.max(0, (trackerState.eyesClosedMs || 0) - dt * 2);
  }

  if (trackerState.eyesClosedMs >= drowsyHoldMs) {
    return {
      status: 'issue',
      reason: 'drowsy',
      label: 'Olhos fechados / sono',
      yaw,
      pitch,
      blink,
      yawMin,
      yawMax,
      isLookingDown,
    };
  }

  return {
    status: 'focused',
    reason: null,
    label: isLookingDown ? 'Anotando no caderno' : 'Focado na tela',
    yaw,
    pitch,
    blink,
    yawMin,
    yawMax,
    isLookingDown,
  };
}

/**
 * Wrapper para webcam + MediaPipe FaceLandmarker no navegador.
 */
export class FocusVision {
  constructor() {
    this.landmarker = null;
    this.loadingPromise = null;
    this.stream = null;
    this.video = null;
    this.ownsVideo = false;
    this.lastTs = 0;
    this.lastSample = null;
  }

  async ensureLandmarker() {
    if (this.landmarker) return this.landmarker;
    if (this.loadingPromise) return this.loadingPromise;

    this.loadingPromise = (async () => {
      const visionMod = await import(MEDIAPIPE_BUNDLE_URL);
      const { FilesetResolver, FaceLandmarker } = visionMod;
      const fileset = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);

      const createWithDelegate = async (delegate) => FaceLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: FACE_LANDMARKER_MODEL_URL,
          delegate,
        },
        runningMode: 'VIDEO',
        numFaces: 1,
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true,
      });

      try {
        this.landmarker = await createWithDelegate('GPU');
      } catch (gpuErr) {
        console.warn('[FOCO/VISÃO] GPU indisponível, usando CPU:', gpuErr);
        this.landmarker = await createWithDelegate('CPU');
      }
      return this.landmarker;
    })().catch((err) => {
      this.loadingPromise = null;
      throw err;
    });

    return this.loadingPromise;
  }

  async start(videoEl = null) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Este navegador não oferece suporte à captura de webcam.');
    }

    this.stop();

    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: 640 },
        height: { ideal: 360 },
        frameRate: { ideal: 15, max: 20 },
        facingMode: 'user',
      },
      audio: false,
    });

    this.stream = stream;

    if (videoEl) {
      this.video = videoEl;
      this.ownsVideo = false;
    } else {
      const v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.autoplay = true;
      this.video = v;
      this.ownsVideo = true;
    }

    this.video.srcObject = stream;
    await new Promise((resolve) => {
      if (this.video.readyState >= 1) { resolve(); return; }
      const onReady = () => {
        this.video.removeEventListener('loadedmetadata', onReady);
        resolve();
      };
      this.video.addEventListener('loadedmetadata', onReady);
      setTimeout(resolve, 1500);
    });

    try {
      await this.video.play();
    } catch (e) {
      // Alguns navegadores já iniciam com autoplay
    }

    await this.ensureLandmarker();
    this.lastTs = 0;
    return true;
  }

  analyzeFrame() {
    if (!this.landmarker || !this.video) return null;
    if (this.video.readyState < 2 || this.video.videoWidth === 0 || this.video.videoHeight === 0) {
      return null;
    }

    const nowTs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const ts = Math.max(nowTs, this.lastTs + 1);
    this.lastTs = ts;

    try {
      const res = this.landmarker.detectForVideo(this.video, ts);
      const facePresent = !!(res && res.faceLandmarks && res.faceLandmarks.length > 0);
      if (!facePresent) {
        this.lastSample = { facePresent: false, yaw: 0, pitch: 0, roll: 0, blink: 0 };
        return this.lastSample;
      }

      const pose = extractHeadPose(res);
      const blink = extractBlinkScore(res);
      this.lastSample = {
        facePresent: true,
        yaw: pose.yaw,
        pitch: pose.pitch,
        roll: pose.roll,
        blink,
      };
      return this.lastSample;
    } catch (err) {
      console.warn('[FOCO/VISÃO] Erro ao analisar frame:', err);
      return null;
    }
  }

  isRunning() {
    return !!(this.stream && this.stream.getTracks().some((t) => t.readyState === 'live'));
  }

  stop() {
    if (this.stream) {
      try {
        this.stream.getTracks().forEach((track) => track.stop());
      } catch (e) {}
      this.stream = null;
    }
    if (this.video) {
      try {
        this.video.pause();
        this.video.srcObject = null;
      } catch (e) {}
      if (this.ownsVideo) {
        this.video = null;
      }
    }
    this.lastSample = null;
  }
}
