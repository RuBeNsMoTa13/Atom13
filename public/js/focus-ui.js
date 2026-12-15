/**
 * CONTROLADOR DE INTERFACE DO MODO FOCO & ATENÇÃO
 * Integra FocusEngine, FocusVision, Audio, AtomCharacter, Card Lateral e Gaveta.
 */

import { FocusVision, computeYawBounds } from './focus-vision.js';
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

export class FocusController {
  constructor(app) {
    this.app = app;
    this.config = FocusStorage.loadConfig();
    this.vision = new FocusVision();
    this.ticker = null;
    this.lastSession = null;
    this.lastVisionSample = null;
    this.lastWindowInfo = null;
    this.lastWindowPollAt = 0;
    this.windowPollInFlight = false;
    this.savingReport = false;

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
    this.syncControlsFromConfig();
    this.renderHistory();
    this.updateYawMeter(0);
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

    // Visão / calibração
    this.useWebcamEl = document.getElementById('focus-use-webcam');
    this.showPreviewEl = document.getElementById('focus-show-preview');
    this.previewWrap = document.getElementById('focus-preview-wrap');
    this.videoEl = document.getElementById('focus-video');
    this.poseReadout = document.getElementById('focus-pose-readout');
    this.yawZone = document.getElementById('focus-yaw-zone');
    this.yawMarker = document.getElementById('focus-yaw-marker');
    this.calSummary = document.getElementById('focus-cal-summary');
    this.calMon1Btn = document.getElementById('focus-cal-mon1-btn');
    this.calMon2Btn = document.getElementById('focus-cal-mon2-btn');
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

    // Checkboxes e inputs
    this.useWebcamEl?.addEventListener('change', async () => {
      this.updateConfig({ useWebcam: this.useWebcamEl.checked });
      if (this.engine.phase !== 'IDLE') {
        if (this.config.useWebcam) {
          await this.startWebcamSensor();
        } else {
          this.vision.stop();
          this.lastVisionSample = null;
          this.updatePreviewVisibility();
        }
      }
    });

    this.showPreviewEl?.addEventListener('change', async () => {
      this.updateConfig({ showPreview: this.showPreviewEl.checked });
      this.updatePreviewVisibility();
      if (this.config.showPreview && this.config.useWebcam && !this.vision.isRunning()) {
        await this.startWebcamSensor();
      }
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

    // Calibração
    this.calMon1Btn?.addEventListener('click', () => this.handleCalibrate(1));
    this.calMon2Btn?.addEventListener('click', () => this.handleCalibrate(2));
    this.calResetBtn?.addEventListener('click', () => {
      const cal = this.engine.resetCalibration();
      this.config = this.engine.config;
      FocusStorage.saveConfig(this.config);
      this.updateCalibrationSummary(cal);
      this.updateYawMeter(this.lastVisionSample ? this.lastVisionSample.yaw : 0);
      this.app.logTerminal('[FOCO]: Calibração dos monitores resetada para o padrão.', 'sys');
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
    this.app.logTerminal(
      `[FOCO]: Modo alterado para ${cleanMode === 'caderno' ? 'PC + Caderno' : 'Somente PC'}.`,
      'sys'
    );
  }

  setDualMonitor(dual) {
    this.updateConfig({ dualMonitor: !!dual });
    this.syncControlsFromConfig();
    this.updateYawMeter(this.lastVisionSample ? this.lastVisionSample.yaw : 0);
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

    this.updatePreviewVisibility();
    this.updateCalibrationSummary(c.calibration);
  }

  updatePreviewVisibility() {
    if (!this.previewWrap) return;
    const show = !!this.config.showPreview && (this.vision.isRunning() || this.engine.phase !== 'IDLE');
    this.previewWrap.classList.toggle('hidden', !show);
  }

  updateCalibrationSummary(cal = {}) {
    if (!this.calSummary) return;
    const fmtDeg = (d) => (Math.round(d) > 0 ? `+${Math.round(d)}°` : `${Math.round(d)}°`);
    const { yawMin, yawMax } = computeYawBounds(this.config);
    const has1 = cal && cal.yaw1 != null;
    const has2 = cal && cal.yaw2 != null && this.config.dualMonitor;
    if (has1 && has2) {
      this.calSummary.textContent = `Calibrado (${fmtDeg(yawMin)} a ${fmtDeg(yawMax)})`;
    } else if (has1) {
      this.calSummary.textContent = `Mon 1 calibrado (${fmtDeg(yawMin)} a ${fmtDeg(yawMax)})`;
    } else {
      this.calSummary.textContent = this.config.dualMonitor
        ? 'Padrão 2 monitores (-38° a +38°)'
        : 'Padrão 1 monitor (-22° a +22°)';
    }
  }

  updateYawMeter(currentYaw = 0) {
    const { yawMin, yawMax } = computeYawBounds(this.config);
    const mapPct = (deg) => Math.max(0, Math.min(100, ((deg + 75) / 150) * 100));
    if (this.yawZone) {
      const leftPct = mapPct(yawMin);
      const rightPct = mapPct(yawMax);
      this.yawZone.style.left = `${leftPct.toFixed(1)}%`;
      this.yawZone.style.width = `${Math.max(4, rightPct - leftPct).toFixed(1)}%`;
    }
    if (this.yawMarker) {
      this.yawMarker.style.left = `${mapPct(currentYaw).toFixed(1)}%`;
    }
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
      this.updatePreviewVisibility();
      return true;
    } catch (err) {
      const msg = (err && err.message) || 'Não foi possível acessar a webcam.';
      this.showVisionError(`Webcam indisponível: ${msg} A sessão segue com Pomodoro e monitor de janelas.`);
      this.app.logTerminal(`[FOCO/VISÃO]: ${msg}`, 'sys');
      return false;
    }
  }

  async handleCalibrate(monitorNum) {
    this.showVisionError('');
    if (!this.vision.isRunning()) {
      const ok = await this.startWebcamSensor();
      if (!ok) return;
      // Aguarda um instante para o primeiro frame da câmera ficar disponível
      await new Promise((r) => setTimeout(r, 450));
    }

    let sample = this.vision.analyzeFrame() || this.lastVisionSample;
    if (!sample || !sample.facePresent) {
      await new Promise((r) => setTimeout(r, 350));
      sample = this.vision.analyzeFrame() || this.lastVisionSample;
    }

    if (!sample || !sample.facePresent) {
      this.showVisionError(`Olhe para o Monitor ${monitorNum} com boa iluminação e clique em Calibrar novamente.`);
      return;
    }

    const cal = this.engine.calibrateMonitor(monitorNum, sample);
    this.config = this.engine.config;
    FocusStorage.saveConfig(this.config);
    this.updateCalibrationSummary(cal);
    this.updateYawMeter(sample.yaw);
    if (this.config.soundAlerts) this.app.audio.playFocusChimeSFX();
    this.app.logTerminal(
      `[FOCO]: Monitor ${monitorNum} calibrado (Yaw ${sample.yaw.toFixed(1)}°, Pitch ${sample.pitch.toFixed(1)}°).`,
      'sys'
    );

    if (this.engine.phase === 'IDLE' && !this.config.showPreview) {
      this.vision.stop();
      this.updatePreviewVisibility();
    }
  }

  async startSession() {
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
      await this.startWebcamSensor();
    } else {
      this.vision.stop();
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
    if (this.ticker) {
      this.ticker.stop();
      this.ticker = null;
    }
    this.vision.stop();
    this.lastVisionSample = null;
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

    this.engine.step(dt, {
      visionSample: this.lastVisionSample,
      windowInfo: this.lastWindowInfo,
      now,
    });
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

    // Leituras ao vivo de pose & barra de monitores
    if (snap.lastVision) {
      const v = snap.lastVision;
      if (this.poseReadout) {
        const blinkPct = Math.round((v.blink || 0) * 100);
        this.poseReadout.textContent = `Yaw: ${v.yaw.toFixed(1)}° · Pitch: ${v.pitch.toFixed(1)}° · Olhos fechados: ${blinkPct}%`;
      }
      this.updateYawMeter(v.yaw);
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
