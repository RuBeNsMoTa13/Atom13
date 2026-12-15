/**
 * CONTROLADOR DE INTERFACE DO MODO FOCO & ATENÇÃO
 * Integra FocusEngine, FocusVision, PiP arrastável da webcam, Mapa 2D, Landmarks e Calibração Guiada.
 */

import {
  FocusVision,
  computeAttentionBounds,
  drawFaceLandmarks,
  evaluateVisionSample,
} from './focus-vision.js';
import {
  FocusEngine,
  FocusStorage,
  buildFocusMarkdownReport,
  createBackgroundTicker,
  formatDurationMs,
  pickAlertPhrase,
} from './focus-engine.js';
import { JarvisAPI } from './api.js';
import { Arquivos } from './conversas.js';

function formatClock(ms) {
  const totalSec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function formatDirectionLabel(yaw, pitch) {
  const y = Number(yaw) || 0;
  const p = Number(pitch) || 0;
  const horiz = Math.abs(y) < 5
    ? 'Centro'
    : (y < 0 ? `Esquerda ${Math.round(-y)}°` : `Direita ${Math.round(y)}°`);
  let vert = '';
  if (p > 10) vert = ` · Cima ${Math.round(p)}°`;
  else if (p < -12) vert = ` · Baixo ${Math.round(-p)}°`;
  return `${horiz}${vert}`;
}

export class FocusController {
  constructor(app) {
    this.app = app;
    this.config = FocusStorage.loadConfig();
    this.vision = new FocusVision();
    this.ticker = null;
    this.previewTicker = null;
    this.previewTracker = { emaYaw: null, emaPitch: null, emaBlink: null, eyesClosedMs: 0 };
    this.lastSession = null;
    this.lastVisionSample = null;
    this.lastWindowInfo = null;
    this.lastWindowPollAt = 0;
    this.windowPollInFlight = false;
    this.savingReport = false;

    this.calState = null; // { target, timer, step, samples, restorePreview }

    this.engine = new FocusEngine(this.config, {
      onStateChange: (snap) => {
        this.renderSnapshot(snap);
        this.syncReactor(snap);
      },
      onTick: (snap) => {
        this.renderSnapshot(snap);
        this.syncReactor(snap);
      },
      onLevel1Alert: (info) => {
        this.syncReactor(this.engine.getSnapshot());
        if (this.config.soundAlerts) {
          this.app.audio.playFocusWarningSFX();
        }
        this.app.logTerminal(`[FOCO]: Atenção (${info.label})`, 'sys');
      },
      onVoiceAlert: (info) => {
        if (this.config.browserNotifications) {
          this.sendBrowserNotification('Atom · Atenção no Estudo', info.phrase);
        }
        const busy =
          this.app.isGenerating ||
          this.app.liveOn ||
          this.app.audio.isListening ||
          this.app.audio.isSpeaking();
        if (this.config.voiceAlerts && !busy) {
          this.app.audio.speakAlert(info.phrase);
        }
        this.app.logTerminal(`[FOCO · ATOM]: ${info.phrase}`, 'sys');
      },
      onPhaseChange: (newPhase, snap) => {
        if (this.config.soundAlerts) {
          this.app.audio.playFocusChimeSFX();
        }
        const phrase = pickAlertPhrase(newPhase === 'break' ? 'break_start' : 'break_end');
        if (this.config.browserNotifications) {
          this.sendBrowserNotification(
            newPhase === 'break' ? 'Atom · Hora da pausa' : 'Atom · De volta ao estudo',
            phrase
          );
        }
        const busy =
          this.app.isGenerating ||
          this.app.liveOn ||
          this.app.audio.isListening ||
          this.app.audio.isSpeaking();
        if (this.config.voiceAlerts && !busy) {
          this.app.audio.speakAlert(phrase);
        }
        this.app.logTerminal(`[FOCO]: ${phrase}`, 'sys');
        this.renderSnapshot(snap);
      },
      onSessionEnd: (summary) => {
        this.cleanupRuntime();
        this.app.reactor.setFocusState(null);
        if (summary && (summary.elapsedMs >= 1000 || summary.distractionCount > 0)) {
          this.lastSession = summary;
          FocusStorage.saveSession(summary);
          this.renderHistory();
          this.saveReportBtn?.classList.remove('hidden');
          this.app.logTerminal(
            `[FOCO]: Sessão encerrada (${formatDurationMs(summary.elapsedMs)}, foco ${summary.focusPercent}%).`,
            'sys'
          );
        }
        this.renderSnapshot(this.engine.getSnapshot());
      },
    });

    this.bindDOM();
    this.bindEvents();
    this.setupPipDrag();
    this.syncControlsFromConfig();
    this.renderHistory();
    this.updateAttentionRadar(0, 0, 'focused', false);
    this.renderSnapshot(this.engine.getSnapshot());
  }

  bindDOM() {
    this.drawer = document.getElementById('focus-drawer');
    this.toggleBtn = document.getElementById('focus-toggle-btn');
    this.btnLabel = document.getElementById('focus-btn-label');

    // Card lateral
    this.card = document.getElementById('focus-telemetry-card');
    this.cardBadge = document.getElementById('focus-card-badge');
    this.cardTimer = document.getElementById('focus-card-timer');
    this.cardPhase = document.getElementById('focus-card-phase');
    this.cardBar = document.getElementById('focus-card-bar');
    this.cardScore = document.getElementById('focus-card-score');
    this.cardDistractions = document.getElementById('focus-card-distractions');
    this.cardModeBtn = document.getElementById('focus-card-mode-btn');
    this.cardPauseBtn = document.getElementById('focus-card-pause-btn');
    this.cardOpenBtn = document.getElementById('focus-card-open-btn');

    // Drawer status e controles
    this.statusPill = document.getElementById('focus-status-pill');
    this.reasonText = document.getElementById('focus-reason-text');
    this.startBtn = document.getElementById('focus-start-btn');
    this.pauseBtn = document.getElementById('focus-pause-btn');
    this.breakBtn = document.getElementById('focus-break-btn');
    this.stopBtn = document.getElementById('focus-stop-btn');
    this.visionErrorEl = document.getElementById('focus-vision-error');

    this.statPhase = document.getElementById('focus-stat-phase');
    this.statTimer = document.getElementById('focus-stat-timer');
    this.statPercent = document.getElementById('focus-stat-percent');
    this.statFocused = document.getElementById('focus-stat-focused');
    this.statDistracted = document.getElementById('focus-stat-distracted');
    this.statStreak = document.getElementById('focus-stat-streak');
    this.saveReportBtn = document.getElementById('focus-save-report-btn');

    // Contexto
    this.modeButtons = Array.from(document.querySelectorAll('#focus-mode-seg [data-study-mode]'));
    this.monitorButtons = Array.from(document.querySelectorAll('#focus-monitors-seg [data-dual-monitor]'));

    // PiP flutuante da webcam
    this.pipEl = document.getElementById('focus-pip');
    this.pipHead = document.getElementById('focus-pip-head');
    this.pipDot = document.getElementById('focus-pip-dot');
    this.pipLandmarksBtn = document.getElementById('focus-pip-landmarks-btn');
    this.pipSizeBtn = document.getElementById('focus-pip-size-btn');
    this.pipCloseBtn = document.getElementById('focus-pip-close-btn');
    this.pipStage = document.getElementById('focus-pip-stage');
    this.videoEl = document.getElementById('focus-video');
    this.landmarksCanvas = document.getElementById('focus-landmarks-canvas');
    this.pipStatus = document.getElementById('focus-pip-status');
    this.poseReadout = document.getElementById('focus-pose-readout');

    // Visão / Mapa 2D / Calibração
    this.useWebcamEl = document.getElementById('focus-use-webcam');
    this.showPreviewEl = document.getElementById('focus-show-preview');
    this.showLandmarksEl = document.getElementById('focus-show-landmarks');
    this.mirrorYawEl = document.getElementById('focus-mirror-yaw');

    this.radarScreenZone = document.getElementById('focus-radar-screen-zone');
    this.radarNotebookZone = document.getElementById('focus-radar-notebook-zone');
    this.pinM1 = document.getElementById('focus-pin-m1');
    this.pinM2 = document.getElementById('focus-pin-m2');
    this.pinCad = document.getElementById('focus-pin-cad');
    this.pinTop = document.getElementById('focus-pin-top');
    this.radarDot = document.getElementById('focus-radar-dot');
    this.directionReadout = document.getElementById('focus-direction-readout');
    this.calSummary = document.getElementById('focus-cal-summary');

    this.calGuideEl = document.getElementById('focus-cal-guide');
    this.calGuideText = document.getElementById('focus-cal-guide-text');
    this.calCancelBtn = document.getElementById('focus-cal-cancel-btn');
    this.calMon1Btn = document.getElementById('focus-cal-mon1-btn');
    this.calMon2Btn = document.getElementById('focus-cal-mon2-btn');
    this.calNotebookBtn = document.getElementById('focus-cal-notebook-btn');
    this.calTopBtn = document.getElementById('focus-cal-top-btn');
    this.calResetBtn = document.getElementById('focus-cal-reset-btn');

    // Janela ativa (Windows local)
    this.useWindowEl = document.getElementById('focus-use-window');
    this.activeWindowText = document.getElementById('focus-active-window-text');
    this.whitelistBtn = document.getElementById('focus-whitelist-btn');
    this.distractingKeywordsEl = document.getElementById('focus-distracting-keywords');
    this.allowedKeywordsEl = document.getElementById('focus-allowed-keywords');

    // Pomodoro & alertas
    this.pomodoroEnabledEl = document.getElementById('focus-pomodoro-enabled');
    this.studyMinutesEl = document.getElementById('focus-study-minutes');
    this.breakMinutesEl = document.getElementById('focus-break-minutes');
    this.graceSecondsEl = document.getElementById('focus-grace-seconds');
    this.voiceAfterEl = document.getElementById('focus-voice-after');
    this.voiceCooldownEl = document.getElementById('focus-voice-cooldown');
    this.voiceAlertsEl = document.getElementById('focus-voice-alerts');
    this.soundAlertsEl = document.getElementById('focus-sound-alerts');
    this.browserNotifEl = document.getElementById('focus-browser-notif');
    this.testVoiceBtn = document.getElementById('focus-test-voice-btn');

    // Histórico
    this.clearHistoryBtn = document.getElementById('focus-clear-history-btn');
    this.historyListEl = document.getElementById('focus-history-list');
  }

  bindEvents() {
    this.toggleBtn?.addEventListener('click', () => this.app.toggleDrawer('focus-drawer'));
    this.cardOpenBtn?.addEventListener('click', () => this.app.toggleDrawer('focus-drawer'));

    this.startBtn?.addEventListener('click', () => this.startSession());
    this.pauseBtn?.addEventListener('click', () => this.togglePause());
    this.cardPauseBtn?.addEventListener('click', () => this.togglePause());
    this.breakBtn?.addEventListener('click', () => this.toggleManualBreak());
    this.stopBtn?.addEventListener('click', () => this.stopSession());
    this.saveReportBtn?.addEventListener('click', () => this.saveReport(this.lastSession || this.engine.buildSessionSummary()));

    // Modo de estudo: drawer e botão rápido do card lateral
    this.modeButtons.forEach((btn) => {
      btn.addEventListener('click', () => this.setStudyMode(btn.dataset.studyMode));
    });
    this.cardModeBtn?.addEventListener('click', () => {
      this.setStudyMode(this.config.studyMode === 'caderno' ? 'pc' : 'caderno');
    });

    // Quantidade de monitores
    this.monitorButtons.forEach((btn) => {
      btn.addEventListener('click', () => this.setDualMonitor(btn.dataset.dualMonitor === '1'));
    });

    // Webcam, PiP flutuante, Landmarks e Inverter eixo
    this.useWebcamEl?.addEventListener('change', async () => {
      this.updateConfig({ useWebcam: this.useWebcamEl.checked });
      if (!this.config.useWebcam) {
        this.cancelCalibration();
        this.stopPreviewTicker();
        this.vision.stop();
        this.lastVisionSample = null;
        this.clearLandmarksCanvas();
        this.updatePreviewVisibility();
      } else if (this.engine.phase !== 'IDLE' || this.config.showPreview) {
        await this.startWebcamSensor();
        if (this.engine.phase === 'IDLE') this.ensurePreviewTicker();
      }
    });

    this.showPreviewEl?.addEventListener('change', () => this.setPreviewVisible(this.showPreviewEl.checked));

    this.showLandmarksEl?.addEventListener('change', () => this.setShowLandmarks(this.showLandmarksEl.checked));
    this.pipLandmarksBtn?.addEventListener('click', () => this.setShowLandmarks(!this.config.showLandmarks));

    this.pipSizeBtn?.addEventListener('click', () => {
      this.updateConfig({ pipLarge: !this.config.pipLarge });
      this.applyPipAppearance();
    });

    this.pipCloseBtn?.addEventListener('click', () => {
      this.cancelCalibration();
      this.setPreviewVisible(false);
    });

    this.mirrorYawEl?.addEventListener('change', () => {
      this.updateConfig({ mirrorYaw: this.mirrorYawEl.checked });
      this.refreshRadarFromLastSample();
    });

    this.useWindowEl?.addEventListener('change', () => {
      this.updateConfig({ useWindowMonitor: this.useWindowEl.checked });
    });

    this.distractingKeywordsEl?.addEventListener('change', () => {
      this.updateConfig({ distractingKeywords: this.distractingKeywordsEl.value });
    });
    this.allowedKeywordsEl?.addEventListener('change', () => {
      this.updateConfig({ allowedKeywords: this.allowedKeywordsEl.value });
    });

    this.pomodoroEnabledEl?.addEventListener('change', () => {
      this.updateConfig({ pomodoroEnabled: this.pomodoroEnabledEl.checked });
      this.renderSnapshot(this.engine.getSnapshot());
    });

    const bindNum = (el, key, min, max, fallback) => {
      el?.addEventListener('change', () => {
        const val = Math.max(min, Math.min(max, Number(el.value) || fallback));
        el.value = String(val);
        this.updateConfig({ [key]: val });
      });
    };
    bindNum(this.studyMinutesEl, 'studyMinutes', 1, 180, 25);
    bindNum(this.breakMinutesEl, 'breakMinutes', 1, 60, 5);
    bindNum(this.graceSecondsEl, 'graceSeconds', 0, 60, 8);
    bindNum(this.voiceAfterEl, 'voiceAlertAfterSeconds', 3, 120, 18);
    bindNum(this.voiceCooldownEl, 'voiceCooldownSeconds', 10, 300, 55);

    this.voiceAlertsEl?.addEventListener('change', () => {
      this.updateConfig({ voiceAlerts: this.voiceAlertsEl.checked });
    });
    this.soundAlertsEl?.addEventListener('change', () => {
      this.updateConfig({ soundAlerts: this.soundAlertsEl.checked });
    });
    this.browserNotifEl?.addEventListener('change', () => {
      this.updateConfig({ browserNotifications: this.browserNotifEl.checked });
      if (this.browserNotifEl.checked && typeof Notification !== 'undefined' && Notification.permission === 'default') {
        try { Notification.requestPermission(); } catch (e) {}
      }
    });

    // Calibração guiada
    this.calMon1Btn?.addEventListener('click', () => this.startGuidedCalibration('mon1'));
    this.calMon2Btn?.addEventListener('click', () => this.startGuidedCalibration('mon2'));
    this.calNotebookBtn?.addEventListener('click', () => this.startGuidedCalibration('notebook'));
    this.calTopBtn?.addEventListener('click', () => this.startGuidedCalibration('top'));
    this.calCancelBtn?.addEventListener('click', () => this.cancelCalibration());
    this.calResetBtn?.addEventListener('click', () => {
      this.cancelCalibration();
      const cal = this.engine.resetCalibration();
      this.config = this.engine.config;
      FocusStorage.saveConfig(this.config);
      this.updateCalibrationSummary(cal);
      this.refreshRadarFromLastSample();
      this.app.logTerminal('[FOCO]: Calibração dos monitores e limites resetada para o padrão.', 'sys');
    });

    // Liberar janela ativa atual
    this.whitelistBtn?.addEventListener('click', () => {
      const title = this.lastWindowInfo && this.lastWindowInfo.title;
      if (!title) return;
      this.engine.whitelistWindow(title);
      this.renderSnapshot(this.engine.getSnapshot());
      this.syncReactor(this.engine.getSnapshot());
      this.app.logTerminal(`[FOCO]: Janela liberada nesta sessão: "${title}"`, 'sys');
    });

    // Testar voz de alerta
    this.testVoiceBtn?.addEventListener('click', () => {
      this.app.audio.ensureAudioContext();
      if (this.config.soundAlerts) this.app.audio.playFocusWarningSFX();
      const phrase = pickAlertPhrase('looking_away');
      this.app.audio.speakAlert(phrase);
    });

    // Limpar histórico
    this.clearHistoryBtn?.addEventListener('click', () => {
      FocusStorage.clearHistory();
      this.renderHistory();
    });

    window.addEventListener('resize', () => this.clampPipPosition());
  }

  setupPipDrag() {
    if (!this.pipEl || !this.pipHead) return;
    let drag = null;

    this.pipHead.addEventListener('pointerdown', (e) => {
      if (e.target && e.target.closest('button')) return;
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      const rect = this.pipEl.getBoundingClientRect();
      drag = {
        pointerId: e.pointerId,
        offsetX: e.clientX - rect.left,
        offsetY: e.clientY - rect.top,
      };
      try { this.pipHead.setPointerCapture(e.pointerId); } catch (err) {}
    });

    this.pipHead.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      const w = this.pipEl.offsetWidth || 268;
      const h = this.pipEl.offsetHeight || 200;
      const maxX = Math.max(8, window.innerWidth - w - 8);
      const maxY = Math.max(8, window.innerHeight - h - 8);
      const left = clamp(Math.round(e.clientX - drag.offsetX), 8, maxX);
      const top = clamp(Math.round(e.clientY - drag.offsetY), 8, maxY);
      this.pipEl.style.left = `${left}px`;
      this.pipEl.style.top = `${top}px`;
      this.pipEl.style.right = 'auto';
      this.pipEl.style.bottom = 'auto';
    });

    const endDrag = (e) => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      drag = null;
      const rect = this.pipEl.getBoundingClientRect();
      if (this.pipEl.style.left && this.pipEl.style.top) {
        this.updateConfig({ pipPos: { left: Math.round(rect.left), top: Math.round(rect.top) } });
      }
    };
    this.pipHead.addEventListener('pointerup', endDrag);
    this.pipHead.addEventListener('pointercancel', endDrag);
  }

  clampPipPosition() {
    if (!this.pipEl || this.pipEl.classList.contains('hidden')) return;
    const pos = this.config.pipPos;
    if (!pos || pos.left == null || pos.top == null) return;
    const w = this.pipEl.offsetWidth || 268;
    const h = this.pipEl.offsetHeight || 200;
    const maxX = Math.max(8, window.innerWidth - w - 8);
    const maxY = Math.max(8, window.innerHeight - h - 8);
    this.pipEl.style.left = `${clamp(pos.left, 8, maxX)}px`;
    this.pipEl.style.top = `${clamp(pos.top, 8, maxY)}px`;
    this.pipEl.style.right = 'auto';
    this.pipEl.style.bottom = 'auto';
  }

  applyPipAppearance() {
    if (!this.pipEl) return;
    this.pipEl.classList.toggle('is-large', !!this.config.pipLarge);
    if (this.pipSizeBtn) this.pipSizeBtn.textContent = this.config.pipLarge ? '−' : '+';
    if (this.pipLandmarksBtn) this.pipLandmarksBtn.classList.toggle('active', !!this.config.showLandmarks);
    this.clampPipPosition();
  }

  async setPreviewVisible(visible) {
    const show = !!visible;
    this.updateConfig({ showPreview: show });
    if (this.showPreviewEl) this.showPreviewEl.checked = show;
    this.updatePreviewVisibility();

    if (show && this.config.useWebcam) {
      if (!this.vision.isRunning()) {
        await this.startWebcamSensor();
      }
      if (this.engine.phase === 'IDLE' && this.vision.isRunning()) {
        this.ensurePreviewTicker();
      }
    } else if (!show && this.engine.phase === 'IDLE') {
      this.stopPreviewTicker();
      this.vision.stop();
      this.lastVisionSample = null;
      this.clearLandmarksCanvas();
    }
  }

  setShowLandmarks(enabled) {
    const on = !!enabled;
    this.updateConfig({ showLandmarks: on });
    if (this.showLandmarksEl) this.showLandmarksEl.checked = on;
    if (this.pipLandmarksBtn) this.pipLandmarksBtn.classList.toggle('active', on);
    if (!on) {
      this.clearLandmarksCanvas();
    } else if (this.lastVisionSample) {
      const snap = this.engine.getSnapshot();
      const statusKey = snap.phase === 'RUNNING' && snap.attentionState !== 'focused'
        ? 'issue'
        : (snap.lastVision && snap.lastVision.inNotebookZone ? 'notebook' : 'focused');
      this.renderLandmarksOverlay(this.lastVisionSample, statusKey);
    }
  }

  updateConfig(patch) {
    this.engine.updateConfig(patch);
    this.config = this.engine.config;
    FocusStorage.saveConfig(this.config);
  }

  setStudyMode(mode) {
    const cleanMode = mode === 'pc' ? 'pc' : 'caderno';
    this.updateConfig({ studyMode: cleanMode });
    this.syncControlsFromConfig();
    this.refreshRadarFromLastSample();
    this.app.logTerminal(
      `[FOCO]: Modo alterado para ${cleanMode === 'caderno' ? 'PC + Caderno' : 'Somente PC'}.`,
      'sys'
    );
  }

  setDualMonitor(dual) {
    this.updateConfig({ dualMonitor: !!dual });
    this.syncControlsFromConfig();
    this.refreshRadarFromLastSample();
  }

  syncControlsFromConfig() {
    const c = this.config;
    this.modeButtons.forEach((b) => b.classList.toggle('active', b.dataset.studyMode === c.studyMode));
    this.monitorButtons.forEach((b) => b.classList.toggle('active', (b.dataset.dualMonitor === '1') === !!c.dualMonitor));

    if (this.cardModeBtn) {
      this.cardModeBtn.textContent = c.studyMode === 'caderno' ? 'PC + Caderno' : 'Somente PC';
    }
    if (this.calMon2Btn) {
      this.calMon2Btn.classList.toggle('hidden', !c.dualMonitor);
    }

    if (this.useWebcamEl) this.useWebcamEl.checked = !!c.useWebcam;
    if (this.showPreviewEl) this.showPreviewEl.checked = !!c.showPreview;
    if (this.showLandmarksEl) this.showLandmarksEl.checked = !!c.showLandmarks;
    if (this.mirrorYawEl) this.mirrorYawEl.checked = !!c.mirrorYaw;
    if (this.useWindowEl) this.useWindowEl.checked = !!c.useWindowMonitor;
    if (this.distractingKeywordsEl) this.distractingKeywordsEl.value = c.distractingKeywords || '';
    if (this.allowedKeywordsEl) this.allowedKeywordsEl.value = c.allowedKeywords || '';
    if (this.pomodoroEnabledEl) this.pomodoroEnabledEl.checked = !!c.pomodoroEnabled;
    if (this.studyMinutesEl) this.studyMinutesEl.value = String(c.studyMinutes ?? 25);
    if (this.breakMinutesEl) this.breakMinutesEl.value = String(c.breakMinutes ?? 5);
    if (this.graceSecondsEl) this.graceSecondsEl.value = String(c.graceSeconds ?? 8);
    if (this.voiceAfterEl) this.voiceAfterEl.value = String(c.voiceAlertAfterSeconds ?? 18);
    if (this.voiceCooldownEl) this.voiceCooldownEl.value = String(c.voiceCooldownSeconds ?? 55);
    if (this.voiceAlertsEl) this.voiceAlertsEl.checked = !!c.voiceAlerts;
    if (this.soundAlertsEl) this.soundAlertsEl.checked = !!c.soundAlerts;
    if (this.browserNotifEl) this.browserNotifEl.checked = !!c.browserNotifications;

    this.applyPipAppearance();
    this.updatePreviewVisibility();
    this.updateCalibrationSummary(c.calibration);
  }

  updatePreviewVisibility() {
    if (!this.pipEl) return;
    const activeCal = !!this.calState;
    const show = (!!this.config.showPreview || activeCal) && !!this.config.useWebcam && (this.vision.isRunning() || this.engine.phase !== 'IDLE' || activeCal);
    this.pipEl.classList.toggle('hidden', !show);
    if (show) this.clampPipPosition();
  }

  updateCalibrationSummary(cal = {}) {
    const c = cal || {};
    const fmtDeg = (d) => (Math.round(d) > 0 ? `+${Math.round(d)}°` : `${Math.round(d)}°`);
    const bounds = computeAttentionBounds(this.config);

    // Estado visual dos botões já calibrados
    this.calMon1Btn?.classList.toggle('is-calibrated', c.yaw1 != null);
    this.calMon2Btn?.classList.toggle('is-calibrated', c.yaw2 != null);
    this.calNotebookBtn?.classList.toggle('is-calibrated', c.pitchNotebook != null);
    this.calTopBtn?.classList.toggle('is-calibrated', c.pitchTop != null);

    if (this.calMon2Btn) {
      if (c.yaw2 != null && c.yaw1 != null) {
        const side = c.yaw2 < c.yaw1 ? 'Esq' : 'Dir';
        this.calMon2Btn.textContent = `2. Outro Monitor (${side})`;
      } else {
        this.calMon2Btn.textContent = '2. Outro Monitor';
      }
    }

    if (!this.calSummary) return;
    const has1 = c.yaw1 != null;
    const has2 = c.yaw2 != null && this.config.dualMonitor;
    let monInfo;
    if (has1 && has2) {
      const sideLabel = c.yaw2 < c.yaw1 ? '2º monitor à esquerda' : '2º monitor à direita';
      monInfo = `Calibrado (${sideLabel}: Esq ${fmtDeg(bounds.yawMin)} ↔ Dir ${fmtDeg(bounds.yawMax)})`;
    } else if (has1) {
      monInfo = `Tela Principal calibrada (Esq ${fmtDeg(bounds.yawMin)} ↔ Dir ${fmtDeg(bounds.yawMax)})`;
    } else {
      monInfo = this.config.dualMonitor
        ? 'Padrão 2 monitores (Esq -38° ↔ Dir +38°)'
        : 'Padrão 1 monitor (Esq -22° ↔ Dir +22°)';
    }

    const extras = [];
    if (c.pitchNotebook != null) extras.push(`Caderno ${fmtDeg(c.pitchNotebook)}`);
    if (c.pitchTop != null) extras.push(`Topo ${fmtDeg(c.pitchTop)}`);
    this.calSummary.textContent = extras.length ? `${monInfo} · ${extras.join(' · ')}` : monInfo;
  }

  updateAttentionRadar(yaw = 0, pitch = 0, statusKey = 'focused', facePresent = true) {
    const mapX = (deg) => clamp(((deg + 70) / 140) * 100, 0, 100);
    const mapY = (deg) => clamp(((55 - deg) / 120) * 100, 0, 100);
    const bounds = computeAttentionBounds(this.config);
    const cal = this.config.calibration || {};

    const leftX = mapX(bounds.yawMin);
    const rightX = mapX(bounds.yawMax);
    const topY = mapY(bounds.pitchMax);
    const bottomScreenY = mapY(bounds.pitchMin);
    const bottomNotebookY = mapY(bounds.notebookMinPitch);

    if (this.radarScreenZone) {
      this.radarScreenZone.style.left = `${leftX.toFixed(1)}%`;
      this.radarScreenZone.style.width = `${Math.max(4, rightX - leftX).toFixed(1)}%`;
      this.radarScreenZone.style.top = `${topY.toFixed(1)}%`;
      this.radarScreenZone.style.height = `${Math.max(6, bottomScreenY - topY).toFixed(1)}%`;
    }

    if (this.radarNotebookZone) {
      const isCaderno = this.config.studyMode === 'caderno';
      this.radarNotebookZone.classList.toggle('hidden', !isCaderno);
      if (isCaderno) {
        this.radarNotebookZone.style.left = `${leftX.toFixed(1)}%`;
        this.radarNotebookZone.style.width = `${Math.max(4, rightX - leftX).toFixed(1)}%`;
        this.radarNotebookZone.style.top = `${bottomScreenY.toFixed(1)}%`;
        this.radarNotebookZone.style.height = `${Math.max(8, bottomNotebookY - bottomScreenY).toFixed(1)}%`;
      }
    }

    // Pins calibrados
    const setPin = (el, visible, xDeg, yDeg) => {
      if (!el) return;
      el.classList.toggle('hidden', !visible);
      if (visible) {
        el.style.left = `${mapX(xDeg).toFixed(1)}%`;
        el.style.top = `${mapY(yDeg).toFixed(1)}%`;
      }
    };
    setPin(this.pinM1, cal.yaw1 != null, cal.yaw1 ?? 0, cal.pitch1 ?? cal.pitch ?? 0);
    setPin(this.pinM2, this.config.dualMonitor && cal.yaw2 != null, cal.yaw2 ?? 0, cal.pitch2 ?? cal.pitch ?? 0);
    setPin(this.pinCad, this.config.studyMode === 'caderno' && cal.pitchNotebook != null, cal.yaw1 ?? 0, cal.pitchNotebook ?? -30);
    setPin(this.pinTop, cal.pitchTop != null, cal.yaw1 ?? 0, cal.pitchTop ?? 18);

    if (this.radarDot) {
      this.radarDot.style.left = `${mapX(yaw).toFixed(1)}%`;
      this.radarDot.style.top = `${mapY(pitch).toFixed(1)}%`;
      this.radarDot.classList.remove('is-notebook', 'is-alert');
      if (statusKey === 'issue' || !facePresent) this.radarDot.classList.add('is-alert');
      else if (statusKey === 'notebook') this.radarDot.classList.add('is-notebook');
      this.radarDot.style.opacity = facePresent ? '1' : '0.45';
    }

    if (this.directionReadout) {
      this.directionReadout.textContent = facePresent
        ? `Olhando: ${formatDirectionLabel(yaw, pitch)}`
        : 'Rosto não detectado';
    }
  }

  getNormalizedPose(sample) {
    if (!sample) return null;
    const yaw = this.config.mirrorYaw ? -(Number(sample.yaw) || 0) : (Number(sample.yaw) || 0);
    return {
      ...sample,
      yaw,
      pitch: Number(sample.pitch) || 0,
      blink: Number(sample.blink) || 0,
    };
  }

  refreshRadarFromLastSample() {
    this.updateCalibrationSummary(this.config.calibration);
    if (this.lastVisionSample && this.lastVisionSample.facePresent) {
      const norm = this.getNormalizedPose(this.lastVisionSample);
      this.updateAttentionRadar(norm.yaw, norm.pitch, 'focused', true);
    } else {
      this.updateAttentionRadar(0, 0, 'focused', false);
    }
  }

  clearLandmarksCanvas() {
    if (!this.landmarksCanvas) return;
    const ctx = this.landmarksCanvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, this.landmarksCanvas.width || 1, this.landmarksCanvas.height || 1);
  }

  renderLandmarksOverlay(sample, statusKey = 'focused') {
    if (!this.landmarksCanvas || !this.videoEl) return;
    if (!this.config.showLandmarks || !sample || !sample.facePresent || !sample.landmarks) {
      this.clearLandmarksCanvas();
      return;
    }
    const vw = this.videoEl.videoWidth;
    const vh = this.videoEl.videoHeight;
    if (!vw || !vh) return;

    if (this.landmarksCanvas.width !== vw || this.landmarksCanvas.height !== vh) {
      this.landmarksCanvas.width = vw;
      this.landmarksCanvas.height = vh;
    }
    if (this.pipStage) {
      this.pipStage.style.aspectRatio = `${vw} / ${vh}`;
    }

    const ctx = this.landmarksCanvas.getContext('2d');
    const norm = this.getNormalizedPose(sample);
    drawFaceLandmarks(ctx, sample.landmarks, vw, vh, {
      status: statusKey,
      yaw: norm ? norm.yaw : 0,
      pitch: norm ? norm.pitch : 0,
    });
  }

  showVisionError(msg = '') {
    if (!this.visionErrorEl) return;
    if (!msg) {
      this.visionErrorEl.textContent = '';
      this.visionErrorEl.classList.add('hidden');
    } else {
      this.visionErrorEl.textContent = msg;
      this.visionErrorEl.classList.remove('hidden');
    }
  }

  async startWebcamSensor() {
    this.showVisionError('');
    try {
      await this.vision.start(this.videoEl);
      if (this.pipStage && this.videoEl && this.videoEl.videoWidth && this.videoEl.videoHeight) {
        this.pipStage.style.aspectRatio = `${this.videoEl.videoWidth} / ${this.videoEl.videoHeight}`;
      }
      this.updatePreviewVisibility();
      return true;
    } catch (err) {
      const msg = (err && err.message) || 'Não foi possível acessar a webcam.';
      this.showVisionError(`Webcam indisponível: ${msg} A sessão segue com Pomodoro e monitor de janelas.`);
      this.app.logTerminal(`[FOCO/VISÃO]: ${msg}`, 'sys');
      return false;
    }
  }

  ensurePreviewTicker() {
    if (this.previewTicker || this.engine.phase !== 'IDLE') return;
    this.previewTicker = createBackgroundTicker(180, (dt) => {
      if (this.engine.phase !== 'IDLE' || !this.vision.isRunning()) {
        this.stopPreviewTicker();
        return;
      }
      const sample = this.vision.analyzeFrame();
      if (!sample) return;
      this.lastVisionSample = sample;

      if (this.calState && sample.facePresent) {
        this.calState.samples.push(this.getNormalizedPose(sample));
        if (this.calState.samples.length > 8) this.calState.samples.shift();
      }

      const ev = evaluateVisionSample(sample, this.config, this.previewTracker, dt);
      const statusKey = ev.status === 'issue' ? 'issue' : (ev.inNotebookZone ? 'notebook' : 'focused');

      this.updateAttentionRadar(ev.yaw, ev.pitch, statusKey, sample.facePresent);
      this.renderLandmarksOverlay(sample, statusKey);
      this.updatePipLiveUi(ev, sample.facePresent, statusKey);
    });
  }

  stopPreviewTicker() {
    if (this.previewTicker) {
      this.previewTicker.stop();
      this.previewTicker = null;
    }
  }

  updatePipLiveUi(visionEval, facePresent, statusKey) {
    if (this.pipDot) {
      this.pipDot.classList.remove('is-focused', 'is-alert');
      if (statusKey === 'issue' || !facePresent) this.pipDot.classList.add('is-alert');
      else this.pipDot.classList.add('is-focused');
    }
    if (this.pipStatus) {
      this.pipStatus.classList.remove('is-focused', 'is-notebook', 'is-alert');
      if (!facePresent) {
        this.pipStatus.classList.add('is-alert');
        this.pipStatus.textContent = 'AUSENTE';
      } else if (statusKey === 'issue') {
        this.pipStatus.classList.add('is-alert');
        this.pipStatus.textContent = visionEval.label || 'ATENÇÃO';
      } else if (statusKey === 'notebook') {
        this.pipStatus.classList.add('is-notebook');
        this.pipStatus.textContent = 'CADERNO';
      } else {
        this.pipStatus.classList.add('is-focused');
        this.pipStatus.textContent = 'FOCADO';
      }
    }
    if (this.poseReadout && visionEval) {
      const blinkPct = Math.round((visionEval.blink || 0) * 100);
      this.poseReadout.textContent = facePresent
        ? `${formatDirectionLabel(visionEval.yaw, visionEval.pitch)} · Olhos: ${blinkPct}%`
        : `Rosto fora da câmera`;
    }
  }

  cancelCalibration() {
    if (!this.calState) return;
    clearInterval(this.calState.timer);
    const restorePreview = this.calState.restorePreview;
    this.calState = null;
    this.calGuideEl?.classList.add('hidden');
    if (restorePreview && !this.config.showPreview && this.engine.phase === 'IDLE') {
      this.stopPreviewTicker();
      this.vision.stop();
      this.clearLandmarksCanvas();
    }
    this.updatePreviewVisibility();
  }

  async startGuidedCalibration(target) {
    if (this.calState && this.calState.target === target) {
      this.cancelCalibration();
      return;
    }
    this.cancelCalibration();
    this.showVisionError('');

    const labels = {
      mon1: 'Olhe para o centro da Tela Principal',
      mon2: 'Olhe para o centro do Outro Monitor',
      notebook: 'Olhe para o seu Caderno na mesa',
      top: 'Olhe para a borda de cima da tela',
    };

    const hadPreview = !!this.config.showPreview;
    if (!this.vision.isRunning()) {
      this.calState = { target, timer: null, step: 3, samples: [], restorePreview: !hadPreview };
      this.updatePreviewVisibility();
      const ok = await this.startWebcamSensor();
      if (!ok) {
        this.cancelCalibration();
        return;
      }
      if (this.engine.phase === 'IDLE') this.ensurePreviewTicker();
    } else {
      this.calState = { target, timer: null, step: 3, samples: [], restorePreview: false };
      this.updatePreviewVisibility();
    }

    const promptText = labels[target] || 'Olhe para o alvo';
    let countdown = 3;
    const renderGuide = () => {
      if (this.calGuideEl && this.calGuideText) {
        this.calGuideEl.classList.remove('hidden');
        this.calGuideText.textContent = `${promptText}... ${countdown}s`;
      }
    };
    renderGuide();

    this.calState.timer = setInterval(() => {
      if (!this.calState) return;
      countdown -= 1;
      if (countdown > 0) {
        renderGuide();
        return;
      }
      this.finishGuidedCalibration();
    }, 800);
  }

  finishGuidedCalibration() {
    const state = this.calState;
    if (!state) return;
    clearInterval(state.timer);

    let samples = state.samples.slice(-5);
    if (samples.length === 0) {
      const fresh = this.vision.analyzeFrame() || this.lastVisionSample;
      if (fresh && fresh.facePresent) samples = [this.getNormalizedPose(fresh)];
    }

    this.calState = null;
    this.calGuideEl?.classList.add('hidden');

    if (samples.length === 0) {
      this.showVisionError('Rosto não detectado ao finalizar calibração. Garanta boa iluminação e tente novamente.');
      if (state.restorePreview && !this.config.showPreview && this.engine.phase === 'IDLE') {
        this.stopPreviewTicker();
        this.vision.stop();
        this.clearLandmarksCanvas();
      }
      this.updatePreviewVisibility();
      return;
    }

    const avg = samples.reduce(
      (acc, s) => ({
        yaw: acc.yaw + s.yaw / samples.length,
        pitch: acc.pitch + s.pitch / samples.length,
        blink: acc.blink + s.blink / samples.length,
      }),
      { yaw: 0, pitch: 0, blink: 0 }
    );

    let cal;
    let logDesc = '';
    if (state.target === 'mon1') {
      cal = this.engine.calibrateMonitor(1, avg);
      logDesc = `Tela Principal calibrada (${formatDirectionLabel(avg.yaw, avg.pitch)})`;
    } else if (state.target === 'mon2') {
      cal = this.engine.calibrateMonitor(2, avg);
      const side = cal.yaw1 != null && cal.yaw2 < cal.yaw1 ? 'esquerda' : 'direita';
      logDesc = `Outro Monitor calibrado à ${side} (${formatDirectionLabel(avg.yaw, avg.pitch)})`;
    } else if (state.target === 'notebook') {
      cal = this.engine.calibrateNotebook(avg);
      logDesc = `Zona do Caderno calibrada (Baixo ${Math.round(-avg.pitch)}°)`;
    } else if (state.target === 'top') {
      cal = this.engine.calibrateTop(avg);
      logDesc = `Limite Superior calibrado (Cima ${Math.round(avg.pitch)}°)`;
    }

    this.config = this.engine.config;
    FocusStorage.saveConfig(this.config);
    this.updateCalibrationSummary(cal);
    this.updateAttentionRadar(avg.yaw, avg.pitch, 'focused', true);
    if (this.config.soundAlerts) this.app.audio.playFocusChimeSFX();
    this.app.logTerminal(`[FOCO]: ${logDesc}.`, 'sys');

    if (state.restorePreview && !this.config.showPreview && this.engine.phase === 'IDLE') {
      this.stopPreviewTicker();
      this.vision.stop();
      this.clearLandmarksCanvas();
    }
    this.updatePreviewVisibility();
  }

  async startSession() {
    this.cancelCalibration();
    this.stopPreviewTicker();
    this.app.audio.ensureAudioContext();
    if (this.config.browserNotifications && typeof Notification !== 'undefined' && Notification.permission === 'default') {
      try { Notification.requestPermission(); } catch (e) {}
    }

    this.showVisionError('');
    this.lastSession = null;
    this.lastVisionSample = null;
    this.lastWindowInfo = null;
    this.lastWindowPollAt = 0;
    this.saveReportBtn?.classList.add('hidden');

    this.engine.start(this.config);

    if (this.config.useWebcam) {
      if (!this.vision.isRunning()) {
        await this.startWebcamSensor();
      }
    } else {
      this.vision.stop();
      this.clearLandmarksCanvas();
    }
    this.updatePreviewVisibility();

    if (this.ticker) this.ticker.stop();
    this.ticker = createBackgroundTicker(250, (dt, now) => this.tick(dt, now));
    this.app.logTerminal('[FOCO]: Sessão iniciada.', 'sys');
  }

  togglePause() {
    if (this.engine.phase === 'PAUSED') {
      this.engine.resume();
    } else if (this.engine.phase === 'RUNNING' || this.engine.phase === 'BREAK') {
      this.engine.pause();
    }
  }

  toggleManualBreak() {
    if (this.engine.phase === 'RUNNING') {
      this.engine.startBreak();
    } else if (this.engine.phase === 'BREAK') {
      this.engine.startStudyBlock();
    }
  }

  stopSession() {
    this.engine.stop();
  }

  cleanupRuntime() {
    this.cancelCalibration();
    this.stopPreviewTicker();
    if (this.ticker) {
      this.ticker.stop();
      this.ticker = null;
    }
    this.vision.stop();
    this.lastVisionSample = null;
    this.clearLandmarksCanvas();
    this.updatePreviewVisibility();
  }

  tick(dt, now) {
    if (this.engine.phase === 'RUNNING') {
      if (this.config.useWebcam && this.vision.isRunning()) {
        const sample = this.vision.analyzeFrame();
        if (sample) {
          this.lastVisionSample = sample;
        }
      }

      if (
        this.config.useWindowMonitor &&
        !this.app.isWeb &&
        !this.windowPollInFlight &&
        now - this.lastWindowPollAt >= 1500
      ) {
        this.pollActiveWindow(now);
      }
    }

    const snap = this.engine.step(dt, {
      visionSample: this.lastVisionSample,
      windowInfo: this.lastWindowInfo,
      now,
    });

    if (this.config.useWebcam && this.vision.isRunning() && this.lastVisionSample) {
      const v = snap.lastVision;
      const statusKey = snap.attentionState !== 'focused'
        ? 'issue'
        : (v && v.inNotebookZone ? 'notebook' : 'focused');
      this.renderLandmarksOverlay(this.lastVisionSample, statusKey);
      this.updatePipLiveUi(v, this.lastVisionSample.facePresent, statusKey);
    }
  }

  async pollActiveWindow(now) {
    this.windowPollInFlight = true;
    this.lastWindowPollAt = now;
    try {
      const info = await JarvisAPI.getActiveWindow();
      if (info && info.supported) {
        this.lastWindowInfo = info;
      }
    } catch (e) {
      // Silencioso para não poluir logs durante estudo
    } finally {
      this.windowPollInFlight = false;
    }
  }

  syncReactor(snap) {
    if (!snap || snap.phase === 'IDLE' || snap.phase === 'PAUSED' || snap.phase === 'BREAK') {
      this.app.reactor.setFocusState(null);
      return;
    }
    this.app.reactor.setFocusState(snap.attentionState === 'focused' ? 'focado' : 'alerta');
  }

  renderSnapshot(snap) {
    if (!snap) return;
    const isIdle = snap.phase === 'IDLE';
    const isPaused = snap.phase === 'PAUSED';
    const isBreak = snap.phase === 'BREAK';
    const isAlert = snap.phase === 'RUNNING' && snap.attentionState !== 'focused';

    // Botão central
    if (this.toggleBtn && this.btnLabel) {
      this.toggleBtn.classList.toggle('active', !isIdle && !isAlert);
      this.toggleBtn.classList.toggle('alerting', isAlert);
      if (isIdle) {
        this.btnLabel.textContent = 'MODO FOCO';
      } else {
        const timerMs = this.config.pomodoroEnabled ? snap.phaseRemainingMs : snap.elapsedMs;
        const prefix = isBreak ? 'PAUSA' : isPaused ? 'PAUSADO' : 'FOCO';
        this.btnLabel.textContent = `${prefix} · ${formatClock(timerMs)}`;
      }
    }

    // Card lateral
    if (this.card) {
      this.card.classList.toggle('hidden', isIdle);
      this.card.classList.toggle('is-alert', isAlert);
    }
    if (!isIdle) {
      const timerMs = this.config.pomodoroEnabled ? snap.phaseRemainingMs : snap.elapsedMs;
      if (this.cardTimer) this.cardTimer.textContent = formatClock(timerMs);
      if (this.cardPhase) {
        this.cardPhase.textContent = isBreak
          ? 'INTERVALO'
          : isPaused
          ? 'PAUSADO'
          : this.config.pomodoroEnabled
          ? `BLOCO ${snap.pomodorosCompleted + 1}`
          : 'TEMPO DE ESTUDO';
      }
      if (this.cardScore) this.cardScore.textContent = `Foco: ${snap.focusPercent}%`;
      if (this.cardDistractions) this.cardDistractions.textContent = `Distrações: ${snap.distractionCount}`;
      if (this.cardBar) this.cardBar.style.width = `${snap.focusPercent}%`;
      if (this.cardPauseBtn) this.cardPauseBtn.textContent = isPaused ? 'Retomar' : 'Pausar';

      if (this.cardBadge) {
        this.cardBadge.className = 'badge-status';
        if (isBreak) {
          this.cardBadge.classList.add('focus-badge-pausa');
          this.cardBadge.textContent = 'PAUSA';
        } else if (isPaused) {
          this.cardBadge.classList.add('focus-badge-pausado');
          this.cardBadge.textContent = 'PAUSADO';
        } else if (snap.attentionState === 'absent') {
          this.cardBadge.classList.add('focus-badge-ausente');
          this.cardBadge.textContent = 'AUSENTE';
        } else if (snap.attentionState === 'distracted') {
          this.cardBadge.classList.add('focus-badge-distraido');
          this.cardBadge.textContent = 'DISTRAÍDO';
        } else {
          this.cardBadge.classList.add('focus-badge-focado');
          this.cardBadge.textContent = 'FOCADO';
        }
      }
    }

    // Controles do drawer
    this.startBtn?.classList.toggle('hidden', !isIdle);
    this.pauseBtn?.classList.toggle('hidden', isIdle);
    this.breakBtn?.classList.toggle('hidden', isIdle || isPaused);
    this.stopBtn?.classList.toggle('hidden', isIdle);

    if (this.pauseBtn) this.pauseBtn.textContent = isPaused ? 'Retomar' : 'Pausar';
    if (this.breakBtn) this.breakBtn.textContent = isBreak ? 'Voltar ao estudo' : 'Pausa agora';

    if (this.statusPill) {
      this.statusPill.className = 'focus-status-pill';
      if (isIdle) {
        this.statusPill.textContent = 'INATIVO';
      } else if (isBreak) {
        this.statusPill.classList.add('is-pausa');
        this.statusPill.textContent = 'INTERVALO';
      } else if (isPaused) {
        this.statusPill.classList.add('is-pausa');
        this.statusPill.textContent = 'PAUSADO';
      } else if (snap.attentionState === 'absent') {
        this.statusPill.classList.add('is-alerta');
        this.statusPill.textContent = 'AUSENTE';
      } else if (snap.attentionState === 'distracted') {
        this.statusPill.classList.add('is-alerta');
        this.statusPill.textContent = 'DISTRAÍDO';
      } else {
        this.statusPill.classList.add('is-focado');
        this.statusPill.textContent = 'FOCADO';
      }
    }

    if (this.reasonText) {
      if (isIdle) {
        this.reasonText.textContent = this.lastSession
          ? `Última sessão: ${this.lastSession.focusPercent}% de foco`
          : 'Pronto para iniciar';
      } else if (isBreak) {
        this.reasonText.textContent = 'Descanse os olhos e faça uma pausa';
      } else if (isPaused) {
        this.reasonText.textContent = 'Monitoramento pausado';
      } else if (snap.activeIssue) {
        this.reasonText.textContent = snap.activeIssue.label;
      } else if (snap.pendingIssue) {
        this.reasonText.textContent = `Atenção: ${snap.pendingIssue.label}...`;
      } else if (snap.lastVision && snap.lastVision.label) {
        this.reasonText.textContent = snap.lastVision.label;
      } else {
        this.reasonText.textContent = this.config.studyMode === 'caderno' ? 'Estudando (PC + Caderno)' : 'Estudando (Somente PC)';
      }
    }

    // Métricas no drawer
    const timerMs = this.config.pomodoroEnabled && !isIdle ? snap.phaseRemainingMs : snap.elapsedMs;
    if (this.statPhase) {
      this.statPhase.textContent = isBreak ? 'Pausa restante' : this.config.pomodoroEnabled && !isIdle ? 'Bloco restante' : 'Tempo decorrido';
    }
    if (this.statTimer) this.statTimer.textContent = formatClock(timerMs);
    if (this.statPercent) this.statPercent.textContent = `${snap.focusPercent}%`;
    if (this.statFocused) this.statFocused.textContent = formatDurationMs(snap.focusedMs);
    if (this.statDistracted) this.statDistracted.textContent = formatDurationMs(snap.distractedMs + snap.absentMs);
    if (this.statStreak) this.statStreak.textContent = `Melhor sequência: ${formatDurationMs(snap.bestStreakMs)}`;

    // Atualiza Mapa 2D durante sessão rodando
    if (!isIdle && snap.lastVision) {
      const v = snap.lastVision;
      const statusKey = v.status === 'issue' ? 'issue' : (v.inNotebookZone ? 'notebook' : 'focused');
      const present = !(this.lastVisionSample && !this.lastVisionSample.facePresent);
      this.updateAttentionRadar(v.yaw, v.pitch, statusKey, present);
    }

    // Janela ativa
    if (this.activeWindowText) {
      if (snap.lastWindow && snap.lastWindow.title) {
        const prefix = snap.lastWindow.process ? `[${snap.lastWindow.process}] ` : '';
        this.activeWindowText.textContent = `${prefix}${snap.lastWindow.title}`;
      } else if (!isIdle && this.config.useWindowMonitor) {
        this.activeWindowText.textContent = 'Monitorando janela em foco...';
      } else {
        this.activeWindowText.textContent = 'Aguardando sessão...';
      }
    }
    if (this.whitelistBtn) {
      const canWhitelist = !isIdle && snap.lastWindow && snap.lastWindow.title && snap.lastWindow.distracting;
      this.whitelistBtn.classList.toggle('hidden', !canWhitelist);
    }
  }

  sendBrowserNotification(title, body) {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    try {
      const n = new Notification(title, { body, icon: 'icons/atom-192.png', silent: true });
      setTimeout(() => { try { n.close(); } catch (e) {} }, 7000);
    } catch (e) {}
  }

  async saveReport(session) {
    if (!session || this.savingReport) return;
    this.savingReport = true;
    try {
      const dateStr = new Date(session.startedAt || Date.now()).toLocaleDateString('pt-BR');
      const title = `Sessão de Foco — ${dateStr}`;
      const content = buildFocusMarkdownReport(session);
      const res = await JarvisAPI.saveFocusReport({ title, content });

      const now = new Date();
      const stamp = now.toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-');
      const filename = (res && res.success && res.filename) ? res.filename : `${stamp}_Sessao_de_Foco.md`;
      const fullContent = (res && res.content) ? res.content : `# ${title}\n\n${content}`;

      Arquivos.add({
        filename,
        title: (res && res.title) || title,
        content: fullContent,
        convId: this.app.conversationId || null,
        convTitle: 'Modo Foco',
      });

      await this.app.loadResearches();
      this.app.reactor.flash('feliz', 1400);
      this.app.logTerminal(`[FOCO]: Relatório salvo em Arquivos (${filename}).`, 'sys');
    } catch (err) {
      this.app.logTerminal(`[FOCO]: Erro ao salvar relatório: ${err.message}`, 'sys');
    } finally {
      this.savingReport = false;
    }
  }

  renderHistory() {
    if (!this.historyListEl) return;
    const list = FocusStorage.loadHistory();
    if (!list.length) {
      this.historyListEl.innerHTML = '<div class="focus-history-empty">Nenhuma sessão de foco concluída ainda.</div>';
      return;
    }

    this.historyListEl.innerHTML = '';
    list.forEach((sess) => {
      const item = document.createElement('div');
      item.className = 'focus-history-item';
      const when = new Date(sess.startedAt || Date.now()).toLocaleString([], {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
      const modeLabel = sess.studyMode === 'pc' ? 'Somente PC' : 'PC + Caderno';
      item.innerHTML = `
        <div class="focus-history-top">
          <span>${when} · ${modeLabel}</span>
          <strong>${sess.focusPercent ?? 100}% foco</strong>
        </div>
        <div class="focus-history-meta">
          <span>Duração: ${formatDurationMs(sess.elapsedMs)}</span>
          <span>Distrações: ${sess.distractionCount ?? 0}</span>
        </div>
        <div>
          <button type="button" class="hud-btn-subtle focus-history-save-btn">Salvar .md</button>
        </div>
      `;
      item.querySelector('.focus-history-save-btn')?.addEventListener('click', () => this.saveReport(sess));
      this.historyListEl.appendChild(item);
    });
  }
}
