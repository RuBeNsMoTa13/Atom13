/**
 * CONTROLADOR DE INTERFACE DO MODO FOCO & ATENÇÃO
 * Integra FocusEngine, FocusVision, Câmera fixa na Telemetria ou flutuante (4 tamanhos),
 * Relógio Pomodoro animado ao lado do Atom, Mapa 2D arrastável, Landmarks oficiais e Calibração Guiada.
 */

import { clockHTML, ATOM_CLOCKS, setClockTime, primeRinging } from './atom-clock.js';

// Som de cada relógio quando o alarme está em 'auto' (Do relógio)
const CLOCK_SOUNDS = { 'atom': 'classico', 'atom-flip': 'flip', 'atom-nixie': 'nixie', 'atom-tomate': 'ketchup', 'atom-ampulheta': 'cristal', 'atom-cronometro': 'cronometro' };
import {
  FocusVision,
  computeAttentionBounds,
  describeFocusContext,
  evaluateVisionSample,
} from './focus-vision.js';
import {
  FocusEngine,
  FocusStorage,
  buildFocusMarkdownReport,
  createBackgroundTicker,
  formatDurationMs,
  pickAlertPhrase,
  DEFAULT_ALERT_PHRASES,
  GAP_MS,
} from './focus-engine.js';
import { JarvisAPI } from './api.js';
import { Arquivos } from './conversas.js';
import { celular, telaAcesa } from './tela.js';

const PIP_SIZES = ['sm', 'md', 'lg', 'xl'];
const PIP_SIZE_LABELS = { sm: 'P', md: 'M', lg: 'G', xl: 'GG' };
const POMO_CIRC = 2 * Math.PI * 50; // <circle r="50"> => ~314.16
const GUARDAR_A_CADA_MS = 5000;

// No celular e no tablet a câmera para quando a página some; no computador ela continua vendo.
const TOQUE = window.matchMedia('(pointer: coarse)');

const PROBLEMAS_DA_CAMERA = {
  NotAllowedError: 'A câmera está bloqueada neste navegador.',
  NotFoundError: 'Não achei nenhuma câmera.',
  NotReadableError: 'Outro programa está usando a câmera.',
};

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

const CLOCK_THEMES = [...ATOM_CLOCKS, 'creme', 'noite', 'anel'];

export class FocusController {
  constructor(app) {
    this.app = app;
    this.config = FocusStorage.loadConfig();
    // O despertador não nasce ao lado do Atom: mesmo que tenha ficado
    // ativado numa visita anterior, ele só aparece se ativar de novo
    // nas configurações do Pomodoro.
    this.config.pomodoroEnabled = false;
    // A câmera sempre começa fixa no painel; destacar é escolha da sessão.
    this.config.cameraPlacement = 'docked';
    // Relógio novo (cubo do Atom com sinos) vira o padrão uma vez; depois vale a escolha salva.
    try {
      if (!localStorage.getItem('atom_alarm_auto')) {
        this.config.pomodoroAlarmSound = 'auto';
        localStorage.setItem('atom_alarm_auto', '1');
        FocusStorage.saveConfig?.(this.config);
      }
      if (!localStorage.getItem('atom_clock_v3')) {
        this.config.pomodoroClockTheme = 'atom';
        localStorage.setItem('atom_clock_v3', '1');
        FocusStorage.saveConfig?.(this.config);
      }
    } catch (e) {}
    try {
      if (!localStorage.getItem('atom_alert_times_v2')) {
        if (Number(this.config.voiceCooldownSeconds) === 55) this.config.voiceCooldownSeconds = 30;
        localStorage.setItem('atom_alert_times_v2', '1');
      }
    } catch (e) {}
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
    this.cameraAbrindo = ''; // o que está acontecendo entre o toque em Ligar e a câmera pronta
    this.guardadaEm = 0;
    this.temGuardada = false;
    this.fechando = false; // a página está indo embora: outra aba pode continuar a sessão

    this.calState = null; // { target, timer, samples }

    this.engine = new FocusEngine(this.config, {
      onStateChange: (snap) => {
        telaAcesa('foco', snap.phase === 'RUNNING' || snap.phase === 'BREAK');
        this.guardarSessao();
        this.renderSnapshot(snap);
        this.syncReactor(snap);
        this.syncCameraPowerUi();
        this.syncCameraPlacement();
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
        // Fim do ciclo: o despertador retrô treme e toca; a voz espera ele parar
        let ringMs = 0;
        if (this.config.pomodoroEnabled) {
          ringMs = this.ringPomodoroAlarm();
        } else if (this.config.soundAlerts) {
          this.app.audio.playFocusChimeSFX();
        }
        const phrase = pickAlertPhrase(newPhase === 'break' ? 'break_start' : 'break_end', {}, 0, this.config.alertPhrases);
        if (this.config.browserNotifications) {
          this.sendBrowserNotification(
            newPhase === 'break' ? 'Atom · Hora da pausa' : 'Atom · De volta ao estudo',
            phrase
          );
        }
        if (this.config.voiceAlerts) {
          const speak = () => {
            const busy =
              this.app.isGenerating ||
              this.app.liveOn ||
              this.app.audio.isListening ||
              this.app.audio.isSpeaking();
            if (!busy) this.app.audio.speakAlert(phrase);
          };
          if (ringMs > 0) setTimeout(speak, ringMs + 250);
          else speak();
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
          if (summary.researched?.length) {
            const top = summary.researched.slice(0, 3).map((r) => r.topic).join(' · ');
            this.app.logTerminal(`[FOCO]: Você pesquisou/usou: ${top}`, 'sys');
          }
        }
        this.renderSnapshot(this.engine.getSnapshot());
      },
    });

    this.bindDOM();
    this.bindEvents();
    this.setupPipDrag();
    this.setupRadarDrag();
    this.syncControlsFromConfig();
    this.renderHistory();
    this.updateAttentionRadar(0, 0, 'focused', false);
    this.renderSnapshot(this.engine.getSnapshot());
  }

  bindDOM() {
    this.hudContainer = document.querySelector('.hud-container');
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

    // Relógio Pomodoro animado ao lado do Atom
    this.pomoClock = document.getElementById('atom-pomodoro-clock');
    this.pomoRing = document.getElementById('atom-pomo-ring');
    this.pomoTime = document.getElementById('atom-pomo-time');
    this.pomoPhase = document.getElementById('atom-pomo-phase');
    this.pomoCycle = document.getElementById('atom-pomo-cycle');
    this.pomoActionBtn = document.getElementById('atom-pomo-action-btn');
    this.pomoHandH = document.getElementById('atom-pomo-hand-h');
    this.pomoHandM = document.getElementById('atom-pomo-hand-m');

    // Drawer status e controles
    this.statusPill = document.getElementById('focus-status-pill');
    this.reasonText = document.getElementById('focus-reason-text');
    this.startBtn = document.getElementById('focus-start-btn');
    this.pauseBtn = document.getElementById('focus-pause-btn');
    this.focoTempo = document.getElementById('foco-tempo');
    this.navTempo = document.getElementById('modos-foco-tempo');
    this.resumoPomodoro = document.getElementById('foco-resumo-pomodoro');
    this.resumoSessao = document.getElementById('foco-resumo-sessao');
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

    // Dock & widget único da webcam (fixa acima da telemetria ou flutuante)
    this.camDock = document.getElementById('focus-cam-dock');
    this.camWidget = document.getElementById('focus-cam-widget');
    this.camHead = document.getElementById('focus-cam-head');
    this.pipDot = document.getElementById('focus-pip-dot');
    this.pipLandmarksBtn = document.getElementById('focus-pip-landmarks-btn');
    this.pipShrinkBtn = document.getElementById('focus-pip-shrink-btn');
    this.pipSizeTag = document.getElementById('focus-pip-size-tag');
    this.pipGrowBtn = document.getElementById('focus-pip-grow-btn');
    this.camFloatBtn = document.getElementById('focus-cam-float-btn');
    this.camPowerBtn = document.getElementById('focus-cam-power-btn');
    this.pipStage = document.getElementById('focus-pip-stage');
    this.videoEl = document.getElementById('focus-video');
    this.landmarksCanvas = document.getElementById('focus-landmarks-canvas');
    this.camOffOverlay = document.getElementById('focus-cam-off-overlay');
    this.camOffText = this.camOffOverlay?.querySelector('.focus-cam-off-text');
    this.camTurnOnBtn = document.getElementById('focus-cam-turnon-btn');
    this.pipStatus = document.getElementById('focus-pip-status');
    this.poseReadout = document.getElementById('focus-pose-readout');

    // Visão / Mapa 2D / Calibração
    this.useWebcamEl = document.getElementById('focus-use-webcam');
    this.camPlacementButtons = Array.from(document.querySelectorAll('#focus-cam-placement-seg [data-cam-placement]'));
    this.showLandmarksEl = document.getElementById('focus-show-landmarks');
    this.mirrorYawEl = document.getElementById('focus-mirror-yaw');

    this.radarEl = document.getElementById('focus-radar-2d');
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
    this.pomodoroThemeEl = document.getElementById('focus-pomodoro-theme');
    this.alarmSoundsEl = document.getElementById('focus-alarm-sounds');
    this.alarmVolumeEl = document.getElementById('focus-alarm-volume');
    this.studyMinutesEl = document.getElementById('focus-study-minutes');
    this.breakMinutesEl = document.getElementById('focus-break-minutes');
    this.graceSecondsEl = document.getElementById('focus-grace-seconds');
    this.voiceCooldownEl = document.getElementById('focus-voice-cooldown');
    this.voiceAlertsEl = document.getElementById('focus-voice-alerts');
    this.soundAlertsEl = document.getElementById('focus-sound-alerts');
    this.browserNotifEl = document.getElementById('focus-browser-notif');
    this.testVoiceBtn = document.getElementById('focus-test-voice-btn');
    this.phraseBoxes = [...document.querySelectorAll('[data-phrase-box]')];
    this.phrasesResetBtn = document.getElementById('focus-phrases-reset-btn');

    // Histórico
    this.clearHistoryBtn = document.getElementById('focus-clear-history-btn');
    this.historyListEl = document.getElementById('focus-history-list');
  }

  bindEvents() {
    this.toggleBtn?.addEventListener('click', () => this.app.modos.alternar('foco'));
    this.cardOpenBtn?.addEventListener('click', () => this.app.modos.ir('foco'));

    this.startBtn?.addEventListener('click', () => this.startSession());
    this.pauseBtn?.addEventListener('click', () => this.togglePause());
    this.cardPauseBtn?.addEventListener('click', () => this.togglePause());
    this.pomoActionBtn?.addEventListener('click', () => {
      this.silencePomodoroAlarm();
      if (this.engine.phase === 'IDLE') this.startSession();
      else this.togglePause();
    });
    // Clicar no despertador enquanto ele toca silencia, igual apertar o botão dele
    this.pomoClock?.addEventListener('click', (ev) => {
      if (ev.target === this.pomoActionBtn) return;
      if (this.pomoClock.classList.contains('is-ringing')) this.silencePomodoroAlarm();
    });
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

    // Controles unificados da câmera (liga/desliga, posição fixa/flutuante, 4 tamanhos, landmarks)
    this.useWebcamEl?.addEventListener('change', async () => {
      if (this.useWebcamEl.checked) {
        await this.turnCameraOn();
      } else {
        this.turnCameraOff();
      }
    });

    this.camTurnOnBtn?.addEventListener('click', () => this.turnCameraOn());
    this.camPowerBtn?.addEventListener('click', () => {
      if (this.vision.isRunning() || this.cameraAbrindo) this.turnCameraOff();
      else this.turnCameraOn();
    });

    this.camPlacementButtons.forEach((btn) => {
      btn.addEventListener('click', () => this.setCameraPlacement(btn.dataset.camPlacement));
    });
    this.camFloatBtn?.addEventListener('click', () => {
      const next = this.config.cameraPlacement === 'floating' ? 'docked' : 'floating';
      this.setCameraPlacement(next);
    });

    this.pipShrinkBtn?.addEventListener('click', () => this.stepPipSize(-1));
    this.pipGrowBtn?.addEventListener('click', () => this.stepPipSize(1));

    this.showLandmarksEl?.addEventListener('change', () => this.setShowLandmarks(this.showLandmarksEl.checked));
    this.pipLandmarksBtn?.addEventListener('click', () => this.setShowLandmarks(!this.config.showLandmarks));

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
      const enabled = this.pomodoroEnabledEl.checked;
      this.updateConfig({ pomodoroEnabled: enabled });
      if (enabled && (this.engine.phase === 'RUNNING' || this.engine.phase === 'BREAK') && this.engine.phaseRemainingMs <= 0) {
        this.engine.phaseRemainingMs = Math.max(1, Number(this.config.studyMinutes) || 25) * 60000;
      }
      const snap = this.engine.getSnapshot();
      this.renderSnapshot(snap);
      this.updatePomodoroClock(snap);
    });

    this.alarmVolumeEl?.addEventListener('input', () => {
      this.updateConfig({ pomodoroAlarmVolume: Number(this.alarmVolumeEl.value) });
    });
    this.renderAlarmSounds();

    this.pomodoroThemeEl?.addEventListener('change', () => {
      this.updateConfig({ pomodoroClockTheme: CLOCK_THEMES.includes(this.pomodoroThemeEl.value) ? this.pomodoroThemeEl.value : 'atom' });
      this.updatePomodoroClock(this.engine.getSnapshot());
    });

    const bindNum = (el, key, min, max, fallback) => {
      el?.addEventListener('change', () => {
        const val = Math.max(min, Math.min(max, Number(el.value) || fallback));
        el.value = String(val);
        this.updateConfig({ [key]: val });
        if (key === 'studyMinutes' || key === 'breakMinutes') {
          this.updatePomodoroClock(this.engine.getSnapshot());
        }
      });
    };
    bindNum(this.studyMinutesEl, 'studyMinutes', 1, 180, 25);
    bindNum(this.breakMinutesEl, 'breakMinutes', 1, 60, 5);
    bindNum(this.graceSecondsEl, 'graceSeconds', 0, 60, 8);
    bindNum(this.voiceCooldownEl, 'voiceCooldownSeconds', 10, 300, 30);

    this.phrasesResetBtn?.addEventListener('click', () => {
      this.updateConfig({ alertPhrases: null });
      this.syncPhraseFields();
    });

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
      const phrase = pickAlertPhrase('looking_away', {}, 0, this.config.alertPhrases);
      this.app.audio.speakAlert(phrase);
    });

    // Limpar histórico
    this.clearHistoryBtn?.addEventListener('click', () => {
      FocusStorage.clearHistory();
      this.renderHistory();
    });

    window.addEventListener('resize', () => this.clampPipPosition());
    window.addEventListener('pagehide', () => { this.fechando = true; this.guardarSessao(); });
    window.addEventListener('pageshow', () => { this.fechando = false; });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.guardarSessao(); });
  }

  // ---------- SESSÃO QUE NÃO SE PERDE ----------
  /** Guarda a sessão aberta neste aparelho. Sem sessão, apaga a que estava guardada. */
  guardarSessao() {
    const sessao = this.engine.saveState(this.contouAte || Date.now()); // o que passou depois disso entra na volta
    this.guardadaEm = Date.now();
    if (!sessao && !this.temGuardada) return; // a guardada pode ser de outra aba
    this.temGuardada = !!sessao;
    if (sessao) Object.assign(sessao, { fechando: this.fechando, modo: this.app.modos?.modo });
    FocusStorage.saveOpen(sessao);
    try { sessionStorage.setItem('atom_foco_aba', sessao?.sessionId || ''); } catch (e) {}
  }

  /** Outra aba aberta está cuidando desta sessão? Ela guarda de poucos em poucos segundos. */
  sessaoDeOutraAba(sessao) {
    let minha = '';
    try { minha = sessionStorage.getItem('atom_foco_aba') || ''; } catch (e) {}
    return minha !== sessao.sessionId && !sessao.fechando && Date.now() - sessao.savedAt < GUARDAR_A_CADA_MS * 3;
  }

  /** A página recarregou no meio do Foco: a sessão continua, contando o tempo que passou. */
  async retomarSessao() {
    const sessao = FocusStorage.loadOpen();
    if (!sessao || this.sessaoDeOutraAba(sessao)) return;
    this.updateConfig({ pomodoroEnabled: !!sessao.pomodoroEnabled });
    if (!this.engine.restoreState(sessao)) return;
    this.syncControlsFromConfig();
    this.ligarRelogio();
    if (sessao.modo === 'foco') this.app.modos.ir('foco');
    this.renderSnapshot(this.engine.getSnapshot());
    this.app.logTerminal('[FOCO]: Sua sessão continuou depois de recarregar a página.', 'sys');
    // A câmera só volta sozinha se já estava permitida: ninguém abre a página e leva um pedido de câmera
    const permissao = await navigator.permissions?.query({ name: 'camera' }).catch(() => null);
    if (this.config.useWebcam && permissao?.state === 'granted' && this.app.modos.modo !== 'gestos') await this.startWebcamSensor();
  }

  ligarRelogio() {
    this.ticker?.stop();
    this.contouAte = Date.now();
    this.ticker = createBackgroundTicker(250, (dt, now) => this.tick(dt, now));
  }

  onDrawerVisibilityChange() {
    this.syncCameraPlacement();
  }

  setupPipDrag() {
    if (!this.camWidget) return;
    let drag = null;
    const draggable = () => this.camWidget.classList.contains('is-floating');

    // Arrasta pegando em qualquer lugar da câmera (vídeo, título, rodapé),
    // menos nos botões.
    this.camWidget.addEventListener('pointerdown', (e) => {
      if (!draggable()) return;
      if (e.target && e.target.closest('button')) return;
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      const rect = this.camWidget.getBoundingClientRect();
      drag = {
        pointerId: e.pointerId,
        offsetX: e.clientX - rect.left,
        offsetY: e.clientY - rect.top,
      };
      try { this.camWidget.setPointerCapture(e.pointerId); } catch (err) {}
    });

    this.camWidget.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      const w = this.camWidget.offsetWidth || 290;
      const h = this.camWidget.offsetHeight || 200;
      const maxX = Math.max(8, window.innerWidth - w - 8);
      const maxY = Math.max(8, window.innerHeight - h - 8);
      const left = clamp(Math.round(e.clientX - drag.offsetX), 8, maxX);
      const top = clamp(Math.round(e.clientY - drag.offsetY), 8, maxY);
      this.camWidget.style.left = `${left}px`;
      this.camWidget.style.top = `${top}px`;
      this.camWidget.style.right = 'auto';
      this.camWidget.style.bottom = 'auto';
    });

    const endDrag = (e) => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      drag = null;
      const rect = this.camWidget.getBoundingClientRect();
      if (this.camWidget.style.left && this.camWidget.style.top) {
        this.updateConfig({ pipPos: { left: Math.round(rect.left), top: Math.round(rect.top) } });
        this.syncCameraPlacement();
      }
    };
    this.camWidget.addEventListener('pointerup', endDrag);
    this.camWidget.addEventListener('pointercancel', endDrag);
  }

  setupRadarDrag() {
    if (!this.radarEl) return;
    const pins = [this.pinM1, this.pinM2, this.pinCad, this.pinTop].filter(Boolean);
    if (!pins.length) return;

    let active = null;

    const applyDragPoint = (pin, target, clientX, clientY) => {
      const rect = this.radarEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const pctX = clamp((clientX - rect.left) / rect.width, 0, 1);
      const pctY = clamp((clientY - rect.top) / rect.height, 0, 1);
      const yaw = clamp(Math.round(((pctX * 140) - 70) * 10) / 10, -65, 65);
      const pitch = clamp(Math.round((55 - (pctY * 120)) * 10) / 10, -60, 48);

      if (target === 'mon1') {
        this.engine.calibrateMonitor(1, { yaw, pitch });
      } else if (target === 'mon2') {
        if (this.config.calibration?.yaw1 == null) {
          this.engine.calibrateMonitor(1, { yaw: 0, pitch: 0 });
        }
        this.engine.calibrateMonitor(2, { yaw, pitch });
      } else if (target === 'notebook') {
        this.engine.calibrateNotebook({ pitch: clamp(pitch, -62, -10) });
      } else if (target === 'top') {
        this.engine.calibrateTop({ pitch: clamp(pitch, 5, 48) });
      }

      this.config = this.engine.config;
      this.updateCalibrationSummary(this.config.calibration);
      this.refreshRadarFromLastSample();
    };

    pins.forEach((pin) => {
      pin.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        const target = pin.dataset.dragPin;
        if (!target) return;
        e.preventDefault();
        e.stopPropagation();
        active = { pin, target, pointerId: e.pointerId };
        pin.classList.add('is-dragging');
        try { pin.setPointerCapture(e.pointerId); } catch (err) {}
        applyDragPoint(pin, target, e.clientX, e.clientY);
      });

      pin.addEventListener('pointermove', (e) => {
        if (!active || active.pin !== pin || e.pointerId !== active.pointerId) return;
        applyDragPoint(pin, active.target, e.clientX, e.clientY);
      });

      const finish = (e) => {
        if (!active || active.pin !== pin || e.pointerId !== active.pointerId) return;
        pin.classList.remove('is-dragging');
        active = null;
        FocusStorage.saveConfig(this.config);
      };
      pin.addEventListener('pointerup', finish);
      pin.addEventListener('pointercancel', finish);
    });
  }

  clampPipPosition() {
    if (!this.camWidget || this.camWidget.classList.contains('hidden')) return;
    if (!this.camWidget.classList.contains('is-floating')) return;
    const pos = this.config.pipPos;
    if (!pos || pos.left == null || pos.top == null) return;
    const w = this.camWidget.offsetWidth || 290;
    const h = this.camWidget.offsetHeight || 200;
    const maxX = Math.max(8, window.innerWidth - w - 8);
    const maxY = Math.max(8, window.innerHeight - h - 8);
    this.camWidget.style.left = `${clamp(pos.left, 8, maxX)}px`;
    this.camWidget.style.top = `${clamp(pos.top, 8, maxY)}px`;
    this.camWidget.style.right = 'auto';
    this.camWidget.style.bottom = 'auto';
  }

  applyPipAppearance() {
    if (!this.camWidget) return;
    const size = PIP_SIZES.includes(this.config.pipSize) ? this.config.pipSize : 'md';
    PIP_SIZES.forEach((s) => this.camWidget.classList.toggle(`size-${s}`, s === size));
    const idx = PIP_SIZES.indexOf(size);
    if (this.pipSizeTag) this.pipSizeTag.textContent = PIP_SIZE_LABELS[size] || 'M';
    if (this.pipShrinkBtn) this.pipShrinkBtn.disabled = idx <= 0;
    if (this.pipGrowBtn) this.pipGrowBtn.disabled = idx >= PIP_SIZES.length - 1;
    if (this.pipLandmarksBtn) this.pipLandmarksBtn.classList.toggle('active', !!this.config.showLandmarks);
    if (this.camWidget.classList.contains('is-floating')) {
      this.clampPipPosition();
    }
  }

  stepPipSize(delta) {
    const current = PIP_SIZES.includes(this.config.pipSize) ? this.config.pipSize : 'md';
    const idx = PIP_SIZES.indexOf(current);
    const nextIdx = clamp(idx + delta, 0, PIP_SIZES.length - 1);
    const nextSize = PIP_SIZES[nextIdx];
    this.updateConfig({ pipSize: nextSize });
    this.applyPipAppearance();
  }

  setCameraPlacement(mode) {
    const clean = mode === 'floating' ? 'floating' : 'docked';
    this.updateConfig({ cameraPlacement: clean });
    this.syncCameraPlacement();
  }

  syncCameraPlacement() {
    if (!this.camWidget) return;
    const shouldShow = this.app.modos?.modo === 'foco' || this.engine.phase !== 'IDLE' || this.vision.isRunning() || !!this.calState;
    const isFloating = this.config.cameraPlacement === 'floating';

    if (isFloating && this.hudContainer) {
      if (this.camWidget.parentElement !== this.hudContainer) {
        this.hudContainer.appendChild(this.camWidget);
      }
      this.camWidget.classList.add('is-floating');
      this.camWidget.classList.toggle('hidden', !shouldShow);
      if (shouldShow) this.clampPipPosition();
      // No celular ela começa por cima do lugar onde estava: guarda esse espaço até a pessoa arrastar
      const guardaLugar = shouldShow && !this.config.pipPos && celular();
      this.camDock?.classList.toggle('hidden', !guardaLugar);
      if (this.camDock) this.camDock.style.height = guardaLugar ? `${this.camWidget.offsetHeight}px` : '';
    } else if (this.camDock) {
      if (this.camWidget.parentElement !== this.camDock) {
        this.camDock.appendChild(this.camWidget);
      }
      this.camWidget.classList.remove('is-floating');
      this.camWidget.style.left = '';
      this.camWidget.style.top = '';
      this.camWidget.style.right = '';
      this.camWidget.style.bottom = '';
      this.camDock.style.height = '';
      this.camDock.classList.toggle('hidden', !shouldShow);
      this.camWidget.classList.toggle('hidden', !shouldShow);
    }

    this.camPlacementButtons.forEach((b) => {
      const active = b.dataset.camPlacement === (isFloating ? 'floating' : 'docked');
      b.classList.toggle('active', active);
      b.setAttribute('aria-checked', active ? 'true' : 'false');
    });

    if (this.camFloatBtn) {
      this.camFloatBtn.textContent = isFloating ? 'Fixar' : 'Destacar';
      this.camFloatBtn.classList.toggle('active', isFloating);
    }

    this.applyPipAppearance();
  }

  renderAlarmSounds() {
    if (!this.alarmSoundsEl) return;
    const sounds = [
      ['auto', 'Do relógio', 'cada modelo tem o seu som'],
      ['classico', 'Clássico', 'dois sinos, o de sempre'],
      ['grave', 'Grave', 'sinos mais baixos e lentos'],
      ['agudo', 'Agudo', 'sinos mais altos e rápidos'],
      ['campainha', 'Campainha', 'um sino só, bem rápido'],
      ['digital', 'Digital', 'bip de relógio digital'],
      ['suave', 'Suave', 'sininhos calmos'],
      ['silencioso', 'Silencioso', 'só treme, sem som'],
    ];
    const current = this.config.pomodoroAlarmSound || 'auto';
    this.alarmSoundsEl.innerHTML = '';
    this.alarmSoundsEl.removeAttribute('role');

    const select = document.createElement('select');
    select.className = 'hud-input focus-alarm-select';
    select.setAttribute('aria-label', 'Som do relógio');
    sounds.forEach(([id, name, desc]) => {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = `${name} · ${desc}`;
      if (id === current) opt.selected = true;
      select.appendChild(opt);
    });
    select.addEventListener('change', () => {
      this.updateConfig({ pomodoroAlarmSound: select.value });
      this.previewAlarmSound(select.value);
    });

    const listenBtn = document.createElement('button');
    listenBtn.type = 'button';
    listenBtn.className = 'hud-btn-subtle focus-alarm-listen';
    listenBtn.textContent = 'Ouvir';
    listenBtn.title = 'Ouvir o som escolhido';
    listenBtn.addEventListener('click', () => this.previewAlarmSound(select.value));

    const row = document.createElement('div');
    row.className = 'focus-alarm-row-min';
    row.append(select, listenBtn);
    this.alarmSoundsEl.appendChild(row);
  }

  previewAlarmSound(style) {
    this.app.audio.ensureAudioContext();
    this.app.audio.playRetroAlarmSFX(2200, this.resolveAlarmSound(style), this.config.pomodoroAlarmVolume ?? 80);
  }

  /** 'auto' = o som combina com o modelo do relógio escolhido. */
  resolveAlarmSound(style) {
    if (style && style !== 'auto') return style;
    return CLOCK_SOUNDS[this.config.pomodoroClockTheme] || 'classico';
  }

  syncPhraseFields() {
    (this.phraseBoxes || []).forEach((box) => {
      const cat = box.getAttribute('data-phrase-box');
      const defaults = DEFAULT_ALERT_PHRASES[cat] || [];
      const custom = this.config.alertPhrases?.[cat];
      const lines = Array.isArray(custom) && custom.length ? custom : defaults;
      box.innerHTML = '';

      const save = () => {
        const values = [...box.querySelectorAll('.focus-phrase-input')]
          .map((el) => el.value.trim()).filter(Boolean);
        const alertPhrases = { ...(this.config.alertPhrases || {}) };
        const isDefault = values.length === defaults.length
          && values.every((v, i) => v === defaults[i]);
        if (!values.length || isDefault) delete alertPhrases[cat];
        else alertPhrases[cat] = values;
        this.updateConfig({ alertPhrases: Object.keys(alertPhrases).length ? alertPhrases : null });
        this.syncPhraseFields();
      };

      lines.forEach((text, idx) => {
        const row = document.createElement('div');
        row.className = 'focus-phrase-row';

        const input = document.createElement('textarea');
        input.rows = 2;
        input.className = 'hud-input focus-phrase-input';
        input.value = text;
        input.setAttribute('aria-label', `Frase ${idx + 1}`);
        input.addEventListener('change', save);

        const listenBtn = document.createElement('button');
        listenBtn.type = 'button';
        listenBtn.className = 'hud-btn-subtle focus-phrase-btn';
        listenBtn.textContent = 'Ouvir';
        listenBtn.title = 'Ouvir esta frase na voz do Atom';
        listenBtn.addEventListener('click', () => {
          this.app.audio.ensureAudioContext();
          this.app.audio.speakAlert(input.value.replaceAll('{app}', 'essa janela'));
        });

        const resetBtn = document.createElement('button');
        resetBtn.type = 'button';
        resetBtn.className = 'hud-btn-subtle focus-phrase-btn';
        resetBtn.textContent = 'Reset';
        resetBtn.title = defaults[idx]
          ? `Voltar para a frase padrão: ${defaults[idx]}`
          : 'Remover esta frase extra';
        resetBtn.disabled = text === defaults[idx];
        resetBtn.addEventListener('click', () => {
          if (defaults[idx]) input.value = defaults[idx];
          else input.value = '';
          save();
        });

        row.append(input, listenBtn, resetBtn);
        box.appendChild(row);
      });

      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'hud-btn-subtle focus-phrase-add';
      addBtn.textContent = '+ Adicionar frase';
      addBtn.addEventListener('click', () => {
        const alertPhrases = { ...(this.config.alertPhrases || {}) };
        alertPhrases[cat] = [...lines, 'Nova frase do Atom'];
        this.updateConfig({ alertPhrases });
        this.syncPhraseFields();
      });
      box.appendChild(addBtn);
    });
  }

  syncCameraPowerUi() {
    const abrindo = this.cameraAbrindo;
    const running = this.vision.isRunning() && !abrindo;
    this.camOffOverlay?.classList.toggle('hidden', running);
    this.camOffOverlay?.classList.toggle('is-abrindo', !!abrindo);
    if (this.camOffText) this.camOffText.textContent = abrindo || 'Câmera desligada';
    this.camTurnOnBtn?.classList.toggle('hidden', !!abrindo);
    this.pipStatus?.classList.toggle('hidden', !running);
    if (this.camPowerBtn) {
      this.camPowerBtn.textContent = running || abrindo ? 'Desligar' : 'Ligar';
      this.camPowerBtn.classList.toggle('active', running);
    }
    if (!running) {
      this.pipDot?.classList.remove('is-focused', 'is-alert');
      if (this.poseReadout) this.poseReadout.textContent = abrindo || 'Câmera desligada';
    }
  }

  async turnCameraOn() {
    this.updateConfig({ useWebcam: true });
    if (this.useWebcamEl) this.useWebcamEl.checked = true;
    const ok = this.vision.isRunning() ? true : await this.startWebcamSensor();
    if (ok && this.engine.phase === 'IDLE' && this.vision.isRunning()) {
      this.ensurePreviewTicker();
    }
    this.syncCameraPowerUi();
    this.syncCameraPlacement();
    return ok;
  }

  turnCameraOff() {
    this.cancelCalibration();
    this.updateConfig({ useWebcam: false });
    if (this.useWebcamEl) this.useWebcamEl.checked = false;
    this.soltarCamera();
    this.refreshRadarFromLastSample();
    this.syncCameraPowerUi();
    this.syncCameraPlacement();
  }

  soltarCamera() {
    this.stopPreviewTicker();
    this.vision.stop();
    this.cameraAbrindo = '';
    this.lastVisionSample = null;
    this.clearLandmarksCanvas();
  }

  /** O modo Gestos usa a mesma webcam: solta a câmera e pausa a sessão, sem mexer nos ajustes. Devolve se pausou agora. */
  emprestarCamera() {
    const contando = this.engine.phase === 'RUNNING' || this.engine.phase === 'BREAK';
    if (contando) this.engine.pause();
    this.cancelCalibration();
    this.soltarCamera();
    this.syncCameraPowerUi();
    return contando;
  }

  /** Sessão pausada volta a enxergar quando o modo Gestos termina. */
  async retomarCamera() {
    if (this.engine.phase !== 'IDLE' && this.config.useWebcam && !this.vision.isRunning()) await this.startWebcamSensor();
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
    this.syncPhraseFields();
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
    if (this.showLandmarksEl) this.showLandmarksEl.checked = !!c.showLandmarks;
    if (this.mirrorYawEl) this.mirrorYawEl.checked = !!c.mirrorYaw;
    if (this.useWindowEl) this.useWindowEl.checked = !!c.useWindowMonitor;
    if (this.distractingKeywordsEl) this.distractingKeywordsEl.value = c.distractingKeywords || '';
    if (this.allowedKeywordsEl) this.allowedKeywordsEl.value = c.allowedKeywords || '';
    if (this.pomodoroEnabledEl) this.pomodoroEnabledEl.checked = !!c.pomodoroEnabled;
    if (this.pomodoroThemeEl) this.pomodoroThemeEl.value = CLOCK_THEMES.includes(c.pomodoroClockTheme) ? c.pomodoroClockTheme : 'atom';
    if (this.alarmVolumeEl) this.alarmVolumeEl.value = String(c.pomodoroAlarmVolume ?? 80);
    this.renderAlarmSounds();
    if (this.studyMinutesEl) this.studyMinutesEl.value = String(c.studyMinutes ?? 25);
    if (this.breakMinutesEl) this.breakMinutesEl.value = String(c.breakMinutes ?? 5);
    if (this.graceSecondsEl) this.graceSecondsEl.value = String(c.graceSeconds ?? 8);
    if (this.voiceCooldownEl) this.voiceCooldownEl.value = String(c.voiceCooldownSeconds ?? 30);
    if (this.voiceAlertsEl) this.voiceAlertsEl.checked = !!c.voiceAlerts;
    if (this.soundAlertsEl) this.soundAlertsEl.checked = !!c.soundAlerts;
    if (this.browserNotifEl) this.browserNotifEl.checked = !!c.browserNotifications;

    this.syncCameraPowerUi();
    this.syncCameraPlacement();
    this.updateCalibrationSummary(c.calibration);
    this.updatePomodoroClock(this.engine.getSnapshot());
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

    // Pinos sempre visíveis nas suas posições atuais (ou padrão) para poder arrastar direto
    const setPin = (el, visible, xDeg, yDeg) => {
      if (!el) return;
      el.classList.toggle('hidden', !visible);
      if (visible) {
        el.style.left = `${mapX(xDeg).toFixed(1)}%`;
        el.style.top = `${mapY(yDeg).toFixed(1)}%`;
      }
    };
    setPin(this.pinM1, true, cal.yaw1 ?? 0, cal.pitch1 ?? cal.pitch ?? 0);
    setPin(this.pinM2, !!this.config.dualMonitor, cal.yaw2 ?? 22, cal.pitch2 ?? cal.pitch1 ?? 0);
    setPin(this.pinCad, this.config.studyMode === 'caderno', cal.yaw1 ?? 0, cal.pitchNotebook ?? -34);
    setPin(this.pinTop, true, cal.yaw1 ?? 0, cal.pitchTop ?? 16);

    if (this.radarDot) {
      this.radarDot.style.left = `${mapX(yaw).toFixed(1)}%`;
      this.radarDot.style.top = `${mapY(pitch).toFixed(1)}%`;
      this.radarDot.classList.remove('is-notebook', 'is-alert');
      if (statusKey === 'issue' || !facePresent) this.radarDot.classList.add('is-alert');
      else if (statusKey === 'notebook') this.radarDot.classList.add('is-notebook');
      this.radarDot.style.opacity = facePresent ? '1' : '0.45';
    }

    // O texto exato do contexto é escrito por updatePipLiveUi; aqui só o
    // estado inicial, antes da primeira leitura da câmera.
    if (this.directionReadout && !this.currentContext) {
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
    this.vision.drawLandmarks(ctx, sample, vw, vh, {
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
    this.cameraAbrindo = 'Ligando a câmera…';
    this.syncCameraPowerUi();
    let ligou = false;
    try {
      ligou = await this.vision.start(this.videoEl, () => {
        this.cameraAbrindo = 'Preparando a leitura do rosto…';
        if (this.pipStage && this.videoEl.videoWidth) {
          this.pipStage.style.aspectRatio = `${this.videoEl.videoWidth} / ${this.videoEl.videoHeight}`;
        }
        this.syncCameraPowerUi();
      });
      if (!ligou) return false; // desligaram no meio: quem desligou já arrumou a tela
    } catch (err) {
      this.vision.stop();
      const motivo = PROBLEMAS_DA_CAMERA[err?.name] || 'Não consegui ligar a câmera.';
      this.showVisionError(`${motivo} ${this.app.isWeb ? 'O Foco funciona sem ela, só com o tempo.' : 'O Foco funciona sem ela, com o tempo e a janela que está na frente.'}`);
      this.app.logTerminal(`[FOCO]: ${motivo} ${err?.message || ''}`, 'sys');
    }
    this.cameraAbrindo = '';
    this.syncCameraPowerUi();
    this.syncCameraPlacement();
    return ligou;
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

      const ev = evaluateVisionSample(sample, this.config, this.previewTracker, Math.min(dt, GAP_MS));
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
    // Contexto exato: o que ele está fazendo, onde está olhando e há quanto
    // tempo está nisso — em vez do genérico "Centro · Olhos abertos".
    const win = this.engine?.lastWindow || this.lastWindowInfo || {};
    const extras = {
      phase: this.engine?.phase || 'IDLE',
      windowTitle: win.title || '',
      windowProcess: win.process || '',
      windowDistracting: !!win.distracting,
    };
    let ctx = describeFocusContext(facePresent ? visionEval : null, this.config, extras);
    const now = Date.now();
    if (ctx.key !== this.contextKey) {
      this.contextKey = ctx.key;
      this.contextSince = now;
    }
    ctx = describeFocusContext(facePresent ? visionEval : null, this.config, {
      ...extras,
      durationMs: now - (this.contextSince || now),
    });
    this.currentContext = ctx;

    if (this.pipStatus) {
      this.pipStatus.classList.remove('is-focused', 'is-notebook', 'is-alert');
      if (!facePresent || statusKey === 'issue') this.pipStatus.classList.add('is-alert');
      else if (statusKey === 'notebook') this.pipStatus.classList.add('is-notebook');
      else this.pipStatus.classList.add('is-focused');
      this.pipStatus.textContent = ctx.badge;
      this.pipStatus.title = ctx.line;
    }
    if (this.poseReadout) {
      this.poseReadout.textContent = ctx.line;
      this.poseReadout.title = ctx.line;
    }
    if (this.directionReadout) {
      this.directionReadout.textContent = ctx.line;
      this.directionReadout.title = ctx.line;
    }
  }

  cancelCalibration() {
    if (!this.calState) return;
    clearInterval(this.calState.timer);
    this.calState = null;
    this.calGuideEl?.classList.add('hidden');
    this.syncCameraPlacement();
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

    this.calState = { target, timer: null, samples: [] };
    this.syncCameraPlacement();

    if (!this.vision.isRunning()) {
      const ok = await this.turnCameraOn();
      if (!ok) {
        this.cancelCalibration();
        return;
      }
    }
    if (this.engine.phase === 'IDLE' && this.vision.isRunning()) {
      this.ensurePreviewTicker();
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
      this.syncCameraPlacement();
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
    this.syncCameraPlacement();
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
    this.ligarRelogio(); // o tempo corre desde o toque, mesmo com a câmera ainda abrindo

    if (this.config.useWebcam) {
      if (!this.vision.isRunning()) {
        await this.startWebcamSensor();
      }
    } else {
      this.vision.stop();
      this.clearLandmarksCanvas();
    }
    this.syncCameraPowerUi();
    this.syncCameraPlacement();

    this.app.logTerminal('[FOCO]: Sessão iniciada.', 'sys');
  }

  togglePause() {
    if (this.engine.phase === 'PAUSED') {
      this.ticker?.reset(); // o tempo pausado não entra na conta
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
    this.silencePomodoroAlarm();
    this.cancelCalibration();
    this.stopPreviewTicker();
    this.ticker?.stop();
    this.ticker = null;
    this.soltarCamera();
    this.syncCameraPowerUi();
    this.syncCameraPlacement();
  }

  tick(dt, now) {
    this.contouAte = now;
    if (now - this.guardadaEm >= GUARDAR_A_CADA_MS) this.guardarSessao();
    // Câmera e janela ativa também na pausa/pausado: o texto de contexto
    // continua exato, mesmo sem contar distração fora do estudo.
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

    const snap = this.engine.step(dt, {
      visionSample: this.lastVisionSample,
      windowInfo: this.lastWindowInfo,
      unseen: document.hidden && TOQUE.matches,
      now,
    });

    if (this.config.useWebcam && this.vision.isRunning() && this.lastVisionSample) {
      const v = this.engine.phase === 'RUNNING' && snap.lastVision
        ? snap.lastVision
        : evaluateVisionSample(this.lastVisionSample, this.config, this.previewTracker, Math.min(dt, GAP_MS));
      const statusKey = v.status === 'issue'
        ? 'issue'
        : (v.inNotebookZone ? 'notebook' : 'focused');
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

  /** Despertador retrô: treme, balança sinos/martelo e toca por ~3,6s. */
  ringPomodoroAlarm() {
    const ringMs = this.config.soundAlerts
      ? (this.app.audio.playRetroAlarmSFX(
          3600,
          this.resolveAlarmSound(this.config.pomodoroAlarmSound || 'auto'),
          this.config.pomodoroAlarmVolume ?? 80,
        ) || 3600)
      : 3600;
    if (this.pomoClock) {
      this.pomoClock.classList.remove('is-ringing');
      // Reinicia a animação mesmo se tocar duas vezes seguidas
      void this.pomoClock.offsetWidth;
      this.pomoClock.classList.add('is-ringing');
      this.syncAtomClockState();
    }
    if (this.pomoRingTimer) clearTimeout(this.pomoRingTimer);
    this.pomoRingTimer = setTimeout(() => this.silencePomodoroAlarm(), ringMs + 150);
    return ringMs;
  }

  silencePomodoroAlarm() {
    if (this.pomoRingTimer) {
      clearTimeout(this.pomoRingTimer);
      this.pomoRingTimer = null;
    }
    this.pomoClock?.classList.remove('is-ringing');
    this.syncAtomClockState();
    this.app.audio.stopRetroAlarmSFX?.();
  }

  updatePomodoroClock(snap) {
    if (!this.pomoClock) return;
    if (!this.config.pomodoroEnabled) {
      this.silencePomodoroAlarm();
      this.pomoClock.classList.add('hidden');
      this.pomoClock.classList.remove('is-running', 'is-paused', 'is-break', 'is-ending');
      return;
    }

    this.pomoClock.classList.remove('hidden');
    const phase = snap ? snap.phase : 'IDLE';
    const isIdle = phase === 'IDLE';
    const isPaused = phase === 'PAUSED';
    const isBreak = phase === 'BREAK' || (isPaused && this.engine?.pausedFromPhase === 'BREAK');

    const studyMin = Math.max(1, Number(this.config.studyMinutes) || 25);
    const breakMin = Math.max(1, Number(this.config.breakMinutes) || 5);
    const totalMs = (isBreak ? breakMin : studyMin) * 60000;
    const rem = isIdle ? totalMs : Math.max(0, Number(snap?.phaseRemainingMs) || 0);
    const frac = isIdle ? 1 : clamp(rem / Math.max(1, totalMs), 0, 1);
    const offset = POMO_CIRC * (1 - frac);

    if (this.pomoRing) this.pomoRing.style.strokeDashoffset = offset.toFixed(2);
    const clockTheme = CLOCK_THEMES.includes(this.config.pomodoroClockTheme) ? this.config.pomodoroClockTheme : 'atom';
    CLOCK_THEMES.forEach((t) => this.pomoClock.classList.toggle(`theme-${t}`, t === clockTheme));
    this.pomoClock.classList.toggle('is-atom-clock', ATOM_CLOCKS.includes(clockTheme));
    if (ATOM_CLOCKS.includes(clockTheme)) this.updateAtomClock(clockTheme, rem, frac, isIdle, isBreak, isPaused);
    // Ponteiros: o grande aponta os minutos que faltam no mostrador
    // (25 min = no 5, andando até o 12); o pequeno marca o bloco atual.
    const minuteDeg = clamp((rem / 60000 / 60) * 360, 0, 360);
    const blockDeg = (((snap?.pomodorosCompleted || 0) % 4) + (1 - frac)) / 4 * 360;
    if (this.pomoHandM) this.pomoHandM.style.transform = `rotate(${minuteDeg.toFixed(2)}deg)`;
    if (this.pomoHandH) this.pomoHandH.style.transform = `rotate(${blockDeg.toFixed(2)}deg)`;
    if (this.pomoTime) this.pomoTime.textContent = formatClock(rem);
    if (this.pomoPhase) {
      this.pomoPhase.textContent = isIdle
        ? 'POMODORO'
        : isBreak
        ? 'PAUSA'
        : isPaused
        ? 'PAUSADO'
        : 'ESTUDO';
    }
    if (this.pomoCycle) {
      this.pomoCycle.textContent = `Bloco ${(snap?.pomodorosCompleted || 0) + 1}`;
    }
    if (this.pomoActionBtn) {
      this.pomoActionBtn.textContent = isIdle ? 'Iniciar' : isPaused ? 'Retomar' : 'Pausar';
    }

    this.pomoClock.classList.toggle('is-running', phase === 'RUNNING' || phase === 'BREAK');
    this.pomoClock.classList.toggle('is-paused', isPaused);
    this.pomoClock.classList.toggle('is-break', isBreak);
    this.pomoClock.classList.toggle('is-ending', !isIdle && !isPaused && rem > 0 && rem < 60000);
    this.syncAtomClockState();
  }

  /** Despertador no estilo do Atom (atom-clock.js): três modelos, menor que o Atom. */
  updateAtomClock(variant, rem, frac, isIdle, isBreak, isPaused) {
    let box = this.pomoClock.querySelector('.pomo-atom');
    if (!box) {
      box = document.createElement('div');
      box.className = 'pomo-atom';
      this.pomoClock.insertBefore(box, this.pomoActionBtn || null);
    }
    if (box.dataset.variant !== variant) {
      box.innerHTML = clockHTML(variant);
      box.dataset.variant = variant;
    }
    const ck = box.firstElementChild;
    if (!ck) return;
    ck.style.setProperty('--ck-frac', frac.toFixed(4));
    ck.classList.toggle('is-running', !isIdle && !isPaused);
    setClockTime(ck, formatClock(rem));
    const ph = ck.querySelector('.ck-phase');
    if (ph) ph.textContent = isIdle ? 'POMODORO' : isBreak ? 'PAUSA' : isPaused ? 'PAUSADO' : 'ESTUDO';
  }

  syncAtomClockState() {
    const ck = this.pomoClock?.querySelector('.pomo-atom .ck');
    if (!ck) return;
    ['is-ringing', 'is-ending', 'is-break', 'is-paused'].forEach((c) =>
      ck.classList.toggle(c, this.pomoClock.classList.contains(c)));
    if (ck.classList.contains('is-ringing')) primeRinging(ck);
  }

  renderSnapshot(snap) {
    if (!snap) return;
    const isIdle = snap.phase === 'IDLE';
    const isPaused = snap.phase === 'PAUSED';
    const isBreak = snap.phase === 'BREAK';
    const isAlert = snap.phase === 'RUNNING' && snap.attentionState !== 'focused';

    this.updatePomodoroClock(snap);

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

    // Tempo grande no centro (quando não há relógio) e na lista de modos
    const tempo = formatClock(this.config.pomodoroEnabled && !isIdle ? snap.phaseRemainingMs : snap.elapsedMs);
    if (this.focoTempo) {
      this.focoTempo.textContent = tempo;
      this.focoTempo.classList.toggle('hidden', !!this.config.pomodoroEnabled);
    }
    if (this.navTempo) this.navTempo.textContent = isIdle ? '' : tempo;
    if (this.resumoPomodoro) {
      this.resumoPomodoro.textContent = this.config.pomodoroEnabled ? `${this.config.studyMinutes} / ${this.config.breakMinutes} min` : 'desligado';
    }
    if (this.resumoSessao) this.resumoSessao.textContent = isIdle ? '' : `${snap.focusPercent}% de foco`;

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
      const esc = (v) => String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const researched = Array.isArray(sess.researched) ? sess.researched.slice(0, 5) : [];
      const researchedHtml = researched.length
        ? `<div class="focus-history-researched"><span>Pesquisou / usou:</span><ul>${researched
            .map((r) => `<li>${esc(r.topic)} <small>· ${formatDurationMs(r.durationMs)}${r.distracting ? ' · distrativo' : ''}</small></li>`)
            .join('')}</ul></div>`
        : '';
      item.innerHTML = `
        <div class="focus-history-top">
          <span>${when} · ${modeLabel}</span>
          <strong>${sess.focusPercent ?? 100}% foco</strong>
        </div>
        <div class="focus-history-meta">
          <span>Duração: ${formatDurationMs(sess.elapsedMs)}</span>
          <span>Distrações: ${sess.distractionCount ?? 0}</span>
        </div>
        ${researchedHtml}
        <div>
          <button type="button" class="hud-btn-subtle focus-history-save-btn">Salvar .md</button>
        </div>
      `;
      item.querySelector('.focus-history-save-btn')?.addEventListener('click', () => this.saveReport(sess));
      this.historyListEl.appendChild(item);
    });
  }
}
