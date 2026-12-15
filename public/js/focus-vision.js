/**
 * MOTOR DE VISÃO LOCAL DO MODO FOCO (MediaPipe Face Landmarker)
 * - Processamento 100% local no navegador (WASM / WebGL), zero envio de vídeo.
 * - Suporte a 2 monitores, limites verticais (cima/baixo), modo PC + Caderno e landmarks.
 */

const MEDIAPIPE_BUNDLE_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/vision_bundle.mjs';
const MEDIAPIPE_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm';
const FACE_LANDMARKER_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;

const FACE_OVAL_PATH = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379,
  378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127,
  162, 21, 54, 103, 67, 109, 10,
];
const LEFT_EYE_PATH = [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7, 33];
const RIGHT_EYE_PATH = [362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382, 362];
const LEFT_BROW_PATH = [70, 63, 105, 66, 107];
const RIGHT_BROW_PATH = [300, 293, 334, 296, 336];
const LIPS_OUTER_PATH = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185, 61];
const NOSE_BRIDGE_PATH = [168, 6, 197, 195, 5, 4, 1];

/**
 * Extrai { yaw, pitch, roll } em graus na perspectiva do usuário (espelho natural):
 * - yaw < 0: olhando para a ESQUERDA
 * - yaw > 0: olhando para a DIREITA
 * - pitch > 0: olhando para CIMA
 * - pitch < 0: olhando para BAIXO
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

    const yaw = -Math.atan2(r02, r22) * RAD_TO_DEG;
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

      const yaw = -Math.atan2(rightCheek.z - leftCheek.z, dx) * RAD_TO_DEG;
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
 * Calcula os limites 2D completos de atenção (esquerda/direita, cima/baixo, caderno e baseline de olhos).
 */
export function computeAttentionBounds(config = {}) {
  const cal = config.calibration || {};
  const dualMonitor = config.dualMonitor !== false;
  const { yawMin, yawMax } = computeYawBounds(config);

  const p1 = cal.pitch1 ?? cal.pitch ?? 0;
  const p2 = (dualMonitor && cal.pitch2 != null) ? cal.pitch2 : p1;
  const screenPitchLow = Math.min(p1, p2);
  const screenPitchHigh = Math.max(p1, p2);

  const pitchMin = screenPitchLow - 18;
  const pitchMax = cal.pitchTop != null
    ? Math.max(cal.pitchTop + 10, screenPitchHigh + 14)
    : screenPitchHigh + 24;
  const notebookMinPitch = cal.pitchNotebook != null
    ? Math.min(pitchMin - 8, cal.pitchNotebook - 14)
    : pitchMin - 36;

  const baseBlink = cal.blinkBaseline != null ? Number(cal.blinkBaseline) : 0.15;
  const blinkThresholdNormal = Math.max(0.58, Math.min(0.82, baseBlink + 0.38));
  const blinkThresholdNotebook = Math.max(0.80, Math.min(0.92, baseBlink + 0.55));

  return {
    yawMin,
    yawMax,
    pitchMin,
    pitchMax,
    notebookMinPitch,
    blinkThresholdNormal,
    blinkThresholdNotebook,
  };
}

/**
 * Avalia um sample de visão usando suavização EMA e regras 2D (2 monitores, cima/baixo, caderno).
 */
export function evaluateVisionSample(sample, config = {}, trackerState = {}, dtMs = 200) {
  const dt = Math.max(0, Number(dtMs) || 0);
  const alpha = 0.35;
  const studyMode = config.studyMode === 'pc' ? 'pc' : 'caderno';
  const bounds = computeAttentionBounds(config);
  const {
    yawMin,
    yawMax,
    pitchMin,
    pitchMax,
    notebookMinPitch,
    blinkThresholdNormal,
    blinkThresholdNotebook,
  } = bounds;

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
      pitchMin,
      pitchMax,
      notebookMinPitch,
      isLookingDown: false,
      inNotebookZone: false,
    };
  }

  const rawYaw = config.mirrorYaw ? -(Number(sample.yaw) || 0) : (Number(sample.yaw) || 0);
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
  const isLookingDown = pitch < pitchMin;
  let inNotebookZone = false;

  if (yaw < yawMin || yaw > yawMax) {
    trackerState.eyesClosedMs = 0;
    return {
      status: 'issue',
      reason: 'looking_away',
      label: yaw < yawMin ? 'Olhando muito à esquerda' : 'Olhando muito à direita',
      yaw,
      pitch,
      blink,
      yawMin,
      yawMax,
      pitchMin,
      pitchMax,
      notebookMinPitch,
      isLookingDown,
      inNotebookZone: false,
    };
  }

  if (pitch > pitchMax) {
    trackerState.eyesClosedMs = 0;
    return {
      status: 'issue',
      reason: 'looking_up',
      label: 'Olhando para cima',
      yaw,
      pitch,
      blink,
      yawMin,
      yawMax,
      pitchMin,
      pitchMax,
      notebookMinPitch,
      isLookingDown: false,
      inNotebookZone: false,
    };
  }

  if (isLookingDown) {
    if (studyMode === 'pc') {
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
        pitchMin,
        pitchMax,
        notebookMinPitch,
        isLookingDown: true,
        inNotebookZone: false,
      };
    }

    if (pitch < notebookMinPitch) {
      trackerState.eyesClosedMs = 0;
      return {
        status: 'issue',
        reason: 'looking_down',
        label: 'Abaixo da zona do caderno',
        yaw,
        pitch,
        blink,
        yawMin,
        yawMax,
        pitchMin,
        pitchMax,
        notebookMinPitch,
        isLookingDown: true,
        inNotebookZone: false,
      };
    }
    inNotebookZone = true;
  }

  const blinkThreshold = inNotebookZone ? blinkThresholdNotebook : blinkThresholdNormal;
  const drowsyHoldMs = inNotebookZone ? 4500 : 2500;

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
      pitchMin,
      pitchMax,
      notebookMinPitch,
      isLookingDown,
      inNotebookZone,
    };
  }

  return {
    status: 'focused',
    reason: null,
    label: inNotebookZone ? 'Anotando no caderno' : 'Focado na tela',
    yaw,
    pitch,
    blink,
    yawMin,
    yawMax,
    pitchMin,
    pitchMax,
    notebookMinPitch,
    isLookingDown,
    inNotebookZone,
  };
}

function strokePath(ctx, landmarks, indices, width, height) {
  if (!indices.length) return;
  ctx.beginPath();
  let started = false;
  for (let i = 0; i < indices.length; i++) {
    const pt = landmarks[indices[i]];
    if (!pt) continue;
    const x = pt.x * width;
    const y = pt.y * height;
    if (!started) {
      ctx.moveTo(x, y);
      started = true;
    } else {
      ctx.lineTo(x, y);
    }
  }
  if (started) ctx.stroke();
}

/**
 * Renderiza malha facial, íris e vetor de direção no canvas sobreposto ao vídeo.
 */
export function drawFaceLandmarks(ctx, landmarks, width, height, opts = {}) {
  if (!ctx || !width || !height) return;
  ctx.clearRect(0, 0, width, height);
  if (!Array.isArray(landmarks) || landmarks.length === 0) return;

  const palette = {
    issue: '#ef4444',
    notebook: '#f59e0b',
    focused: '#10b981',
  };
  const color = palette[opts.status] || palette.focused;

  ctx.save();

  // Pontos sutis da malha (468 pontos principais)
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.35;
  const meshCount = Math.min(468, landmarks.length);
  for (let i = 0; i < meshCount; i++) {
    const pt = landmarks[i];
    if (!pt) continue;
    ctx.beginPath();
    ctx.arc(pt.x * width, pt.y * height, 1.1, 0, Math.PI * 2);
    ctx.fill();
  }

  // Contornos estruturais
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.3;
  strokePath(ctx, landmarks, FACE_OVAL_PATH, width, height);
  strokePath(ctx, landmarks, LEFT_BROW_PATH, width, height);
  strokePath(ctx, landmarks, RIGHT_BROW_PATH, width, height);
  strokePath(ctx, landmarks, LEFT_EYE_PATH, width, height);
  strokePath(ctx, landmarks, RIGHT_EYE_PATH, width, height);
  strokePath(ctx, landmarks, LIPS_OUTER_PATH, width, height);
  strokePath(ctx, landmarks, NOSE_BRIDGE_PATH, width, height);

  // Íris (468..477) em destaque
  if (landmarks.length >= 478) {
    ctx.globalAlpha = 0.95;
    [468, 473].forEach((centerIdx, idx) => {
      const c = landmarks[centerIdx];
      const edge = landmarks[centerIdx + 1];
      if (!c) return;
      const cx = c.x * width;
      const cy = c.y * height;
      const radius = edge
        ? Math.max(2.5, Math.hypot((edge.x - c.x) * width, (edge.y - c.y) * height))
        : 3.5;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, 1.8, 0, Math.PI * 2);
      ctx.fill();
      if (idx === 0 && opts.irisOnly) return;
    });
  }

  // Vetor curto da direção estimada saindo da ponta do nariz
  const nose = landmarks[1];
  if (nose) {
    const yawRad = (Number(opts.yaw) || 0) * DEG_TO_RAD;
    const pitchRad = (Number(opts.pitch) || 0) * DEG_TO_RAD;
    const len = Math.min(width, height) * 0.16;
    const nx = nose.x * width;
    const ny = nose.y * height;
    // Canvas tem CSS scaleX(-1): na tela espelhada, yaw > 0 (direita) equivale a -X no canvas bruto
    const tx = nx - Math.sin(yawRad) * len;
    const ty = ny - Math.sin(pitchRad) * len;

    ctx.globalAlpha = 0.95;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(nx, ny);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(tx, ty, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Wrapper para webcam + MediaPipe FaceLandmarker no navegador.
 */
export class FocusVision {
  constructor() {
    this.landmarker = null;
    this.DrawingUtilsClass = null;
    this.FaceLandmarkerClass = null;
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
      const { FilesetResolver, FaceLandmarker, DrawingUtils } = visionMod;
      this.FaceLandmarkerClass = FaceLandmarker || null;
      this.DrawingUtilsClass = DrawingUtils || null;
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

  drawLandmarks(ctx, sample, width, height, opts = {}) {
    if (!ctx || !width || !height) return;
    ctx.clearRect(0, 0, width, height);
    if (!sample || !sample.facePresent || !Array.isArray(sample.landmarks) || sample.landmarks.length === 0) {
      return;
    }

    const palette = {
      issue: '#ef4444',
      notebook: '#f59e0b',
      focused: '#10b981',
    };
    const color = palette[opts.status] || palette.focused;
    const FL = this.FaceLandmarkerClass;
    const DU = this.DrawingUtilsClass;

    if (DU && FL) {
      try {
        const drawingUtils = new DU(ctx);
        const lm = sample.landmarks;
        if (FL.FACE_LANDMARKS_TESSELATION) {
          drawingUtils.drawConnectors(lm, FL.FACE_LANDMARKS_TESSELATION, {
            color: `${color}45`,
            lineWidth: 0.6,
          });
        }
        const contourGroups = [
          [FL.FACE_LANDMARKS_FACE_OVAL, 1.3],
          [FL.FACE_LANDMARKS_RIGHT_EYE, 1.4],
          [FL.FACE_LANDMARKS_LEFT_EYE, 1.4],
          [FL.FACE_LANDMARKS_RIGHT_EYEBROW, 1.3],
          [FL.FACE_LANDMARKS_LEFT_EYEBROW, 1.3],
          [FL.FACE_LANDMARKS_LIPS, 1.3],
          [FL.FACE_LANDMARKS_RIGHT_IRIS, 1.5],
          [FL.FACE_LANDMARKS_LEFT_IRIS, 1.5],
        ];
        contourGroups.forEach(([conn, lineWidth]) => {
          if (conn) drawingUtils.drawConnectors(lm, conn, { color, lineWidth });
        });

        const nose = lm[1];
        if (nose) {
          const yawRad = (Number(opts.yaw) || 0) * DEG_TO_RAD;
          const pitchRad = (Number(opts.pitch) || 0) * DEG_TO_RAD;
          const len = Math.min(width, height) * 0.16;
          const nx = nose.x * width;
          const ny = nose.y * height;
          const tx = nx - Math.sin(yawRad) * len;
          const ty = ny - Math.sin(pitchRad) * len;
          ctx.save();
          ctx.strokeStyle = color;
          ctx.fillStyle = color;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(nx, ny);
          ctx.lineTo(tx, ty);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(tx, ty, 3, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        return;
      } catch (e) {
        // Fallback para renderer Canvas local caso DrawingUtils falhe
      }
    }

    drawFaceLandmarks(ctx, sample.landmarks, width, height, opts);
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
        this.lastSample = { facePresent: false, yaw: 0, pitch: 0, roll: 0, blink: 0, landmarks: null };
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
        landmarks: res.faceLandmarks[0],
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
