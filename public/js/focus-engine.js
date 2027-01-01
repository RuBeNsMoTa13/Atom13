/**
 * MOTOR HÍBRIDO DE ATENÇÃO E MODO FOCO DO ATOM
 * - Combina visão local (webcam), monitor de janelas (Windows local) e Pomodoro opcional.
 * - Independente de DOM para permitir testes unitários em Node.
 */

import { evaluateVisionSample } from './focus-vision.js';

const CONFIG_KEY = 'atom_focus_config';
const HISTORY_KEY = 'atom_focus_history';
const OPEN_KEY = 'atom_focus_aberta';
const MAX_HISTORY = 30;

export const DEFAULT_ALERT_PHRASES = {
  looking_away: [
    'Ei, notei que você desviou o olhar dos monitores. Bora voltar para o foco?',
    'Atenção! Faz alguns segundos que você não olha para a tela de estudo.',
    'Opa, algo tirou sua atenção dos monitores. Vamos retomar os estudos?',
  ],
  looking_down: [
    'Você está olhando para baixo no modo Somente PC. Se pegou o caderno, ative o modo PC mais Caderno.',
    'Notei que você olhou para baixo. Se estiver anotando no caderno, troque para o modo Caderno; senão, foco na tela!',
    'Cuidado para não se distrair olhando para baixo. Se estiver usando caderno físico, ative o modo PC mais Caderno.',
  ],
  looking_up: [
    'Ei, você está olhando para cima longe das telas. Bora voltar para o foco?',
    'Atenção! Seu olhar subiu acima da área dos monitores faz alguns segundos.',
    'Opa, foco nas telas de estudo! Se a sua tela for mais alta, calibre o limite de cima.',
  ],
  absent: [
    'Não estou te vendo na mesa. Se for pausa rápida tudo bem, senão bora voltar a estudar!',
    'Cadê você? Você saiu da frente da câmera faz um tempinho.',
    'Mesa vazia detectada. Quando voltar, vamos retomar o ritmo!',
  ],
  drowsy: [
    'Ei, você está com sono? Notei seus olhos fechados faz alguns segundos. Dá uma levantada e bebe uma água!',
    'Estou percebendo que você está ficando sonolento. Melhor fazer uma pausa rápida para não dormir estudando!',
    'Ei, acorda aí! Você parece sonolento com os olhos fechados. Respira fundo ou faz um intervalo curto.',
  ],
  distracting_app: [
    `Você abriu {app}. Se não faz parte do estudo, feche e volte ao foco — ou clique em liberar esta janela.`,
    `Detectei {app} em foco. Hora de estudar! Se for aula ou material, você pode liberar esta janela no painel.`,
    `Atenção: {app} está na sua frente. Bora voltar para o estudo ou liberar esta janela se for conteúdo da aula?`,
  ],
  break_start: [
    'Bloco de estudo concluído! Hora da pausa. Descanse um pouco os olhos.',
    'Mandou bem, bloco fechado! Aproveite esses minutos de descanso.',
  ],
  break_end: [
    'Pausa encerrada! Hora de voltar para o próximo bloco de estudo.',
    'Intervalo finalizado. Vamos retomar os estudos com foco total?',
  ],
};


export const DEFAULT_FOCUS_CONFIG = {
  studyMode: 'caderno', // 'caderno' | 'pc'
  dualMonitor: true,
  useWebcam: true,
  useWindowMonitor: true,
  pomodoroEnabled: false,
  pomodoroClockTheme: 'atom', // 'atom' | 'creme' | 'noite' | 'anel'
  pomodoroAlarmSound: 'auto', // auto (som do relógio) | classico | grave | agudo | campainha | digital | suave | silencioso
  pomodoroAlarmVolume: 80, // 0-100
  studyMinutes: 25,
  breakMinutes: 5,
  graceSeconds: 8, // tolerância: passou disso distraído, conta e o Atom fala
  voiceAlerts: true,
  voiceCooldownSeconds: 30, // espera mínima entre um aviso falado e outro
  alertPhrases: null, // null = frases padrão; objeto por situação = personalizadas
  soundAlerts: true,
  browserNotifications: true,
  cameraPlacement: 'docked', // 'docked' | 'floating'
  pipSize: 'md', // 'sm' | 'md' | 'lg' | 'xl'
  showLandmarks: false,
  showFace: true, // a imagem da webcam na tela; sem ela, a câmera continua vendo
  mirrorYaw: false,
  pipPos: null,
  calibration: {
    yaw1: null,
    pitch1: null,
    yaw2: null,
    pitch2: null,
    pitchTop: null,
    pitchNotebook: null,
    blinkBaseline: null,
    pitch: null,
  },
  distractingKeywords:
    'youtube, instagram, tiktok, twitter, x.com, reddit, twitch, netflix, prime video, disney+, whatsapp, telegram, discord, steam, epic games, valorant, league of legends',
  allowedKeywords:
    'aula, curso, estudo, matemática, física, programação, tutorial, documentação, revisão, exercício, apostila, pdf',
};

export function mergeFocusConfig(base, override) {
  const src = override && typeof override === 'object' ? override : {};
  return {
    ...base,
    ...src,
    alertPhrases: src.alertPhrases && typeof src.alertPhrases === 'object'
      ? { ...(base.alertPhrases || {}), ...src.alertPhrases }
      : (base.alertPhrases || null),
    calibration: {
      ...(base.calibration || {
        yaw1: null,
        pitch1: null,
        yaw2: null,
        pitch2: null,
        pitchTop: null,
        pitchNotebook: null,
        blinkBaseline: null,
        pitch: null,
      }),
      ...(src.calibration || {}),
    },
  };
}

function parseKeywords(value) {
  if (Array.isArray(value)) {
    return value.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean);
  }
  return String(value || '')
    .split(/[,;\n]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

const isWordChar = (ch) => !!ch && /[\p{L}\p{N}]/u.test(ch);

/**
 * A palavra tem que começar no início de uma palavra do título ("x.com" não é linux.com).
 * Endereço de site tem que bater inteiro; as outras aceitam o resto da palavra ("aula" vale para "aulas").
 */
function hasKeyword(haystack, keyword) {
  const isSite = /\.\p{L}+$/u.test(keyword);
  for (let i = haystack.indexOf(keyword); i >= 0; i = haystack.indexOf(keyword, i + 1)) {
    const startsWord = !isWordChar(haystack[i - 1]) || !isWordChar(keyword[0]);
    if (startsWord && !(isSite && isWordChar(haystack[i + keyword.length]))) return true;
  }
  return false;
}

/**
 * Classifica o título/processo da janela ativa no Windows local.
 */
export function classifyWindowTitle(title, processName = '', config = DEFAULT_FOCUS_CONFIG, sessionWhitelist = []) {
  const titleStr = String(title || '').trim();
  const procStr = String(processName || '').trim();
  const haystack = `${titleStr} ${procStr}`.trim().toLowerCase();

  if (!haystack) {
    return { distracting: false, matched: null, title: titleStr, process: procStr };
  }

  const titleLower = titleStr.toLowerCase();
  const whitelist = Array.isArray(sessionWhitelist) ? sessionWhitelist : [];
  for (let i = 0; i < whitelist.length; i++) {
    const w = String(whitelist[i] || '').trim().toLowerCase();
    if (w && (titleLower === w || haystack.includes(w))) {
      return { distracting: false, whitelisted: true, matched: null, title: titleStr, process: procStr };
    }
  }

  const allowed = parseKeywords(config.allowedKeywords);
  for (let i = 0; i < allowed.length; i++) {
    if (hasKeyword(haystack, allowed[i])) {
      return { distracting: false, allowed: true, matched: allowed[i], title: titleStr, process: procStr };
    }
  }

  const distracting = parseKeywords(config.distractingKeywords);
  for (let i = 0; i < distracting.length; i++) {
    if (hasKeyword(haystack, distracting[i])) {
      return { distracting: true, matched: distracting[i], title: titleStr, process: procStr };
    }
  }

  return { distracting: false, matched: null, title: titleStr, process: procStr };
}

/**
 * Seleciona frases faladas naturais para o Atom em cada situação do Modo Foco.
 */
export function pickAlertPhrase(reason, context = {}, seedIndex = 0, customPhrases = null) {
  const appName = context.matched || context.process || context.title || 'essa janela';
  const custom = customPhrases && Array.isArray(customPhrases[reason])
    ? customPhrases[reason].map((t) => String(t || '').trim()).filter(Boolean)
    : [];
  const list = custom.length
    ? custom
    : (DEFAULT_ALERT_PHRASES[reason] || DEFAULT_ALERT_PHRASES.looking_away);
  const idx = Math.abs(Math.floor(Number(seedIndex) || 0)) % list.length;
  return list[idx].replaceAll('{app}', appName);
}

/**
 * Extrai o assunto pesquisado/usado do título da janela ativa.
 * Busca no Google vira só o termo; navegador sai do fim; o próprio Atom
 * e guias vazias não contam. Retorna null quando não há assunto.
 */
export function extractResearchTopic(title, process = '') {
  let t = String(title || '').trim();
  if (!t) return null;
  t = t.replace(/\s*[-–—|]\s*(Google Chrome|Microsoft\u200b? Edge|Brave|Mozilla Firefox|Opera|Arc)$/i, '').trim();
  const search = t.match(/^(.*?)\s*[-–—|]\s*(Pesquisa Google|Google Search|Pesquisa do Google|Bing|DuckDuckGo)$/i);
  if (search) t = search[1].trim();
  if (!t || /^(nova guia|new tab|página inicial|atom|a\.t\.o\.m\.)$/i.test(t)) return null;
  if (/atom13|a\.t\.o\.m/i.test(t) && /vercel|localhost/i.test(t)) return null;
  return { topic: t.slice(0, 120), app: String(process || '').replace(/\.exe$/i, '') };
}

export function formatDurationMs(ms) {
  const totalSec = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
  return `${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}

/**
 * Gera relatório Markdown estruturado da sessão de foco.
 */
export function buildFocusMarkdownReport(session) {
  const s = session || {};
  const when = new Date(s.startedAt || Date.now()).toLocaleString('pt-BR');
  const modeLabel = s.studyMode === 'pc' ? 'Somente PC' : 'PC + Caderno';
  const monitorsLabel = s.dualMonitor === false ? '1 Monitor' : '2 Monitores';
  const sensors = [
    s.useWebcam ? 'Webcam Local (MediaPipe)' : null,
    s.useWindowMonitor ? 'Monitor de Janelas' : null,
    s.pomodoroEnabled ? `Pomodoro (${s.studyMinutes || 25}/${s.breakMinutes || 5} min)` : null,
  ].filter(Boolean).join(' + ') || 'Cronômetro simples';

  const lines = [
    `## Resumo da Sessão de Foco`,
    ``,
    `| Métrica | Valor |`,
    `| :--- | :--- |`,
    `| **Início da Sessão** | ${when} |`,
    `| **Modo de Estudo** | ${modeLabel} |`,
    `| **Configuração de Tela** | ${monitorsLabel} |`,
    `| **Sensores Ativos** | ${sensors} |`,
    `| **Tempo Total Estudando** | ${formatDurationMs(s.elapsedMs)} |`,
    `| **Tempo Focado** | ${formatDurationMs(s.focusedMs)} |`,
    `| **Tempo Distraído** | ${formatDurationMs(s.distractedMs)} |`,
    `| **Tempo Ausente** | ${formatDurationMs(s.absentMs)} |`,
    ...(s.unseenMs >= 1000 ? [`| **Tempo com a Tela Apagada** | ${formatDurationMs(s.unseenMs)} |`] : []),
    `| **Taxa de Foco** | ${s.focusPercent ?? 100}% |`,
    `| **Melhor Sequência Focada** | ${formatDurationMs(s.bestStreakMs)} |`,
    `| **Total de Distrações** | ${s.distractionCount ?? 0} |`,
    `| **Blocos Pomodoro Concluídos** | ${s.pomodorosCompleted ?? 0} |`,
    ``,
  ];

  const researched = Array.isArray(s.researched) ? s.researched : [];
  if (researched.length) {
    lines.push(`## O que foi pesquisado / usado (${researched.length})`, ``);
    researched.forEach((r) => {
      const app = r.app ? ` (${r.app})` : '';
      const tag = r.distracting ? ' — distrativo' : '';
      lines.push(`- **${String(r.topic || '').replace(/\|/g, '/')}**${app} · ${formatDurationMs(r.durationMs)}${tag}`);
    });
    lines.push(``);
  }

  const events = Array.isArray(s.events) ? s.events : [];
  if (events.length === 0) {
    lines.push(`## Eventos de Distração`, ``, `Nenhuma distração registrada nesta sessão! Excelente consistência.`);
  } else {
    lines.push(
      `## Eventos de Distração (${events.length})`,
      ``,
      `| Horário | Motivo | Duração | Detalhe |`,
      `| :--- | :--- | :--- | :--- |`
    );
    events.forEach((ev) => {
      const t = new Date(ev.timestamp || Date.now()).toLocaleTimeString('pt-BR');
      const reason = String(ev.label || ev.reason || 'Distração').replace(/\|/g, '/');
      const detail = String(ev.detail || '-').replace(/\|/g, '/');
      lines.push(`| ${t} | ${reason} | ${formatDurationMs(ev.durationMs)} | ${detail} |`);
    });
  }

  return lines.join('\n');
}

export const FocusStorage = {
  loadConfig() {
    try {
      const raw = localStorage.getItem(CONFIG_KEY);
      if (!raw) return mergeFocusConfig(DEFAULT_FOCUS_CONFIG, null);
      return mergeFocusConfig(DEFAULT_FOCUS_CONFIG, JSON.parse(raw));
    } catch (e) {
      return mergeFocusConfig(DEFAULT_FOCUS_CONFIG, null);
    }
  },

  saveConfig(cfg) {
    try {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(mergeFocusConfig(DEFAULT_FOCUS_CONFIG, cfg)));
      return true;
    } catch (e) {
      return false;
    }
  },

  loadHistory() {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  },

  saveSession(session) {
    if (!session) return [];
    let list = this.loadHistory().filter((x) => x.id !== session.id);
    list.unshift(session);
    list = list.slice(0, MAX_HISTORY);
    try {
      while (list.length > 0) {
        try {
          localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
          break;
        } catch (err) {
          list.pop();
        }
      }
    } catch (e) {}
    return list;
  },

  clearHistory() {
    try {
      localStorage.removeItem(HISTORY_KEY);
    } catch (e) {}
  },

  /** Sessão em andamento, para não se perder se a página recarregar. */
  saveOpen(state) {
    try {
      if (state) localStorage.setItem(OPEN_KEY, JSON.stringify(state));
      else localStorage.removeItem(OPEN_KEY);
    } catch (e) {}
  },

  loadOpen() {
    try {
      return JSON.parse(localStorage.getItem(OPEN_KEY) || 'null');
    } catch (e) {
      return null;
    }
  },
};

/**
 * Cria ticker resistente ao throttling de abas em segundo plano via Web Worker inline.
 * Quando a tela apaga ou o computador dorme, a volta entrega o tempo todo de uma vez.
 */
export function createBackgroundTicker(intervalMs, onTick) {
  let worker = null;
  let timer = null;
  let blobUrl = null;
  let lastTs = Date.now();
  const safeMs = Math.max(50, Number(intervalMs) || 200);

  const tick = () => {
    const now = Date.now();
    const dt = Math.max(0, now - lastTs);
    lastTs = now;
    onTick(dt, now);
  };

  try {
    if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined' && URL.createObjectURL) {
      const code = `setInterval(function(){ postMessage(1); }, ${safeMs});`;
      blobUrl = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
      worker = new Worker(blobUrl);
      worker.onmessage = tick;
    }
  } catch (e) {
    worker = null;
  }

  if (!worker) {
    timer = setInterval(tick, safeMs);
  }

  return {
    /** Recomeça a contagem daqui: o que ficou para trás não conta. */
    reset() { lastTs = Date.now(); },
    stop() {
      if (worker) {
        try { worker.terminate(); } catch (e) {}
        worker = null;
      }
      if (blobUrl) {
        try { URL.revokeObjectURL(blobUrl); } catch (e) {}
        blobUrl = null;
      }
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
  };
}

/** Um salto maior que isto quer dizer que ninguém estava olhando: tela apagada, aba congelada, computador dormindo. */
export const GAP_MS = 5000;
/** Sumiu por mais tempo que isto: a sessão espera pausada, em vez de contar a noite inteira como estudo. */
export const MAX_GAP_MS = 3 * 60 * 60 * 1000;

/** O que a sessão precisa para continuar depois de recarregar a página. */
const SAVED_FIELDS = [
  'phase', 'pausedFromPhase', 'sessionId', 'startedAt', 'elapsedMs', 'breakMs', 'focusedMs', 'distractedMs', 'absentMs', 'unseenMs',
  'currentStreakMs', 'bestStreakMs', 'distractionCount', 'pomodorosCompleted', 'phaseRemainingMs', 'events', 'sessionWhitelist', 'watching',
];

/**
 * Máquina de estado híbrida de atenção, Pomodoro e escalonamento de alertas.
 */
export class FocusEngine {
  constructor(config = {}, callbacks = {}) {
    this.config = mergeFocusConfig(DEFAULT_FOCUS_CONFIG, config);
    this.callbacks = callbacks || {};
    this.resetState();
  }

  resetState() {
    this.phase = 'IDLE'; // 'IDLE' | 'RUNNING' | 'PAUSED' | 'BREAK'
    this.pausedFromPhase = 'RUNNING';
    this.sessionId = null;
    this.startedAt = null;
    this.elapsedMs = 0;
    this.breakMs = 0;
    this.focusedMs = 0;
    this.distractedMs = 0;
    this.absentMs = 0;
    this.unseenMs = 0; // contou, mas a câmera não estava vendo
    this.watching = false; // já teve câmera ou janela para olhar nesta sessão
    this.currentStreakMs = 0;
    this.bestStreakMs = 0;
    this.distractionCount = 0;
    this.pomodorosCompleted = 0;
    this.phaseRemainingMs = 0;

    this.attentionState = 'focused'; // 'focused' | 'distracted' | 'absent'
    this.activeIssue = null;
    this.activeIssueDurationMs = 0;
    this.pendingIssue = null;
    this.pendingIssueMs = 0;
    this.recoveryMs = 0;
    this.lastVoiceAlertAt = null;
    this.voiceAlertSeed = 0;

    this.events = [];
    this.researchTrail = new Map();
    this.sessionWhitelist = [];
    this.visionTracker = { emaYaw: null, emaPitch: null, emaBlink: null, eyesClosedMs: 0 };
    this.lastVision = null;
    this.lastWindow = null;
  }

  updateConfig(patch) {
    this.config = mergeFocusConfig(this.config, patch);
  }

  calibrateMonitor(monitorNum, pose) {
    if (!pose) return null;
    const yaw = Number(pose.yaw) || 0;
    const pitch = Number(pose.pitch) || 0;
    const cal = { ...this.config.calibration };
    if (monitorNum === 1) {
      cal.yaw1 = Math.round(yaw * 10) / 10;
      cal.pitch1 = Math.round(pitch * 10) / 10;
      cal.pitch = cal.pitch1;
      if (pose.blink != null && Number.isFinite(Number(pose.blink)) && Number(pose.blink) < 0.5) {
        cal.blinkBaseline = Math.round(Number(pose.blink) * 100) / 100;
      }
    } else if (monitorNum === 2) {
      cal.yaw2 = Math.round(yaw * 10) / 10;
      cal.pitch2 = Math.round(pitch * 10) / 10;
      if (cal.pitch == null) cal.pitch = cal.pitch2;
    }
    this.updateConfig({ calibration: cal });
    return cal;
  }

  calibrateNotebook(pose) {
    if (!pose) return null;
    const pitch = Number(pose.pitch) || 0;
    const cal = {
      ...this.config.calibration,
      pitchNotebook: Math.round(pitch * 10) / 10,
    };
    this.updateConfig({ calibration: cal });
    return cal;
  }

  calibrateTop(pose) {
    if (!pose) return null;
    const pitch = Number(pose.pitch) || 0;
    const cal = {
      ...this.config.calibration,
      pitchTop: Math.round(pitch * 10) / 10,
    };
    this.updateConfig({ calibration: cal });
    return cal;
  }

  resetCalibration() {
    const cal = {
      yaw1: null,
      pitch1: null,
      yaw2: null,
      pitch2: null,
      pitchTop: null,
      pitchNotebook: null,
      blinkBaseline: null,
      pitch: null,
    };
    this.updateConfig({ calibration: cal });
    return cal;
  }

  whitelistWindow(title) {
    const clean = String(title || '').trim();
    if (!clean) return false;
    if (!this.sessionWhitelist.includes(clean)) {
      this.sessionWhitelist.push(clean);
    }
    if (this.activeIssue && this.activeIssue.reason === 'distracting_app') {
      const lastEv = this.events[this.events.length - 1];
      if (lastEv) lastEv.durationMs = this.activeIssueDurationMs;
      this.attentionState = 'focused';
      this.activeIssue = null;
      this.activeIssueDurationMs = 0;
      this.recoveryMs = 0;
    }
    if (this.pendingIssue && this.pendingIssue.reason === 'distracting_app') {
      this.pendingIssue = null;
      this.pendingIssueMs = 0;
    }
    if (this.lastWindow) {
      this.lastWindow.distracting = false;
      this.lastWindow.matched = null;
    }
    return true;
  }

  start(overrideConfig = null) {
    if (overrideConfig) this.updateConfig(overrideConfig);
    this.resetState();
    this.sessionId = 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    this.startedAt = Date.now();
    this.phase = 'RUNNING';
    this.phaseRemainingMs = this.config.pomodoroEnabled
      ? Math.max(1, Number(this.config.studyMinutes) || 25) * 60000
      : 0;
    this.callbacks.onStateChange?.(this.getSnapshot());
    return this.getSnapshot();
  }

  pause() {
    if (this.phase !== 'RUNNING' && this.phase !== 'BREAK') return;
    this.pausedFromPhase = this.phase;
    this.phase = 'PAUSED';
    this.callbacks.onStateChange?.(this.getSnapshot());
  }

  resume() {
    if (this.phase !== 'PAUSED') return;
    this.phase = this.pausedFromPhase || 'RUNNING';
    this.callbacks.onStateChange?.(this.getSnapshot());
  }

  startBreak() {
    this.setPhase('BREAK');
    return this.announcePhase();
  }

  startStudyBlock() {
    this.setPhase('RUNNING');
    return this.announcePhase();
  }

  setPhase(phase) {
    this.clearIssue();
    this.phase = phase;
    const minutes = phase === 'BREAK' ? Number(this.config.breakMinutes) || 5 : Number(this.config.studyMinutes) || 25;
    this.phaseRemainingMs = Math.max(1, minutes) * 60000;
  }

  announcePhase() {
    const snap = this.getSnapshot();
    this.callbacks.onPhaseChange?.(this.phase === 'BREAK' ? 'break' : 'study', snap);
    this.callbacks.onStateChange?.(snap);
    return snap;
  }

  /** Fecha a distração em aberto, com a duração que ela teve. */
  clearIssue() {
    if (this.attentionState !== 'focused') {
      const lastEv = this.events[this.events.length - 1];
      if (lastEv) lastEv.durationMs = this.activeIssueDurationMs;
    }
    this.attentionState = 'focused';
    this.activeIssue = null;
    this.activeIssueDurationMs = 0;
    this.pendingIssue = null;
    this.pendingIssueMs = 0;
    this.recoveryMs = 0;
  }

  /**
   * Tempo em que ninguém estava olhando. O relógio anda o tempo certo, bloco por bloco, mas isso
   * não vira distração nem ausência. Sem câmera nem janela para vigiar, conta como foco, como sempre.
   */
  passUnseen(gapMs) {
    if (gapMs > MAX_GAP_MS) {
      this.clearIssue();
      this.pause();
      return this.getSnapshot();
    }
    this.clearIssue();
    let left = gapMs;
    let turned = false;
    while (left > 0) {
      const timed = this.config.pomodoroEnabled;
      const part = timed ? Math.min(left, Math.max(0, this.phaseRemainingMs)) : left;
      left -= part;
      if (this.phase === 'BREAK') this.breakMs += part;
      else {
        this.elapsedMs += part;
        if (this.watching) this.unseenMs += part;
        else this.addFocus(part);
      }
      if (!timed) break;
      this.phaseRemainingMs -= part;
      if (this.phaseRemainingMs > 0) break;
      if (this.phase === 'RUNNING') this.pomodorosCompleted += 1;
      this.setPhase(this.phase === 'RUNNING' ? 'BREAK' : 'RUNNING');
      turned = true;
    }
    if (turned) return this.announcePhase();
    const snap = this.getSnapshot();
    this.callbacks.onTick?.(snap);
    return snap;
  }

  addFocus(ms) {
    this.focusedMs += ms;
    this.currentStreakMs += ms;
    if (this.currentStreakMs > this.bestStreakMs) this.bestStreakMs = this.currentStreakMs;
  }

  /** Sessão aberta, pronta para guardar. null quando não há sessão. */
  saveState(now = Date.now()) {
    if (this.phase === 'IDLE') return null;
    const state = { savedAt: now, pomodoroEnabled: !!this.config.pomodoroEnabled, researchTrail: [...this.researchTrail] };
    SAVED_FIELDS.forEach((key) => { state[key] = this[key]; });
    return state;
  }

  /** Continua uma sessão guardada. O tempo fora da página conta como tela apagada. */
  restoreState(state, now = Date.now()) {
    if (!state || !['RUNNING', 'BREAK', 'PAUSED'].includes(state.phase)) return false;
    this.resetState();
    SAVED_FIELDS.forEach((key) => { if (state[key] != null) this[key] = state[key]; });
    this.researchTrail = new Map(Array.isArray(state.researchTrail) ? state.researchTrail : []);
    this.updateConfig({ pomodoroEnabled: !!state.pomodoroEnabled });
    const away = Math.max(0, now - (Number(state.savedAt) || now));
    if (this.phase !== 'PAUSED') this.passUnseen(away);
    this.callbacks.onStateChange?.(this.getSnapshot());
    return true;
  }

  stop() {
    if (this.phase === 'IDLE') return null;
    this.clearIssue();
    const summary = this.buildSessionSummary();
    this.phase = 'IDLE';
    this.callbacks.onSessionEnd?.(summary);
    this.callbacks.onStateChange?.(this.getSnapshot());
    return summary;
  }

  step(dtMs, { visionSample = null, windowInfo = null, now = Date.now(), unseen = false } = {}) {
    const dt = Math.max(0, Number(dtMs) || 0);
    if (this.phase === 'IDLE' || this.phase === 'PAUSED') {
      return this.getSnapshot();
    }
    if (visionSample || windowInfo) this.watching = true;
    if (unseen || dt > GAP_MS) return this.passUnseen(dt);

    if (this.phase === 'BREAK') {
      this.breakMs += dt;
      if (this.config.pomodoroEnabled) {
        this.phaseRemainingMs -= dt;
        if (this.phaseRemainingMs <= 0) {
          return this.startStudyBlock();
        }
      }
      const snap = this.getSnapshot();
      this.callbacks.onTick?.(snap);
      return snap;
    }

    // RUNNING
    this.elapsedMs += dt;

    if (this.config.pomodoroEnabled) {
      this.phaseRemainingMs -= dt;
      if (this.phaseRemainingMs <= 0) {
        this.pomodorosCompleted += 1;
        return this.startBreak();
      }
    }

    // 1. Janela ativa (Windows local)
    let windowEval = { distracting: false };
    if (this.config.useWindowMonitor && windowInfo && windowInfo.supported !== false && windowInfo.title) {
      windowEval = classifyWindowTitle(windowInfo.title, windowInfo.process, this.config, this.sessionWhitelist);
      this.lastWindow = {
        title: windowInfo.title,
        process: windowInfo.process || '',
        distracting: windowEval.distracting,
        matched: windowEval.matched,
      };
      const found = extractResearchTopic(windowInfo.title, windowInfo.process);
      if (found) {
        const key = found.topic.toLowerCase();
        const entry = this.researchTrail.get(key) || {
          topic: found.topic, app: found.app, durationMs: 0,
          distracting: false, firstSeenAt: now,
        };
        entry.durationMs += dt;
        entry.distracting = entry.distracting || !!windowEval.distracting;
        this.researchTrail.set(key, entry);
      }
    } else if (windowInfo && windowInfo.title === '') {
      this.lastWindow = { title: '', process: '', distracting: false, matched: null };
    }

    // 2. Visão da webcam (local)
    let visionEval = null;
    if (this.config.useWebcam && visionSample) {
      visionEval = evaluateVisionSample(visionSample, this.config, this.visionTracker, dt);
      this.lastVision = visionEval;
    }

    // 3. Fusão híbrida
    let rawIssue = null;
    if (windowEval.distracting) {
      rawIssue = {
        reason: 'distracting_app',
        label: windowEval.matched ? `App: ${windowEval.matched}` : 'Janela distrativa',
        detail: windowInfo.title || windowInfo.process || '',
        matched: windowEval.matched,
      };
    } else if (visionEval && visionEval.status === 'issue') {
      rawIssue = {
        reason: visionEval.reason,
        label: visionEval.label,
        detail: visionEval.label,
      };
    }

    // Um tempo só: passou da tolerância distraído, conta como distração
    // e o Atom fala na hora. Depois, espera o intervalo entre avisos.
    const graceMs = Math.max(0, Number(this.config.graceSeconds ?? 8)) * 1000;
    const isDrowsy = !!(rawIssue && rawIssue.reason === 'drowsy');
    const effectiveGraceMs = isDrowsy ? Math.min(graceMs, 1000) : graceMs;
    const voiceCooldownMs = Math.max(5000, Number(this.config.voiceCooldownSeconds ?? 30) * 1000);
    const returnDebounceMs = 1000;

    if (rawIssue) {
      this.recoveryMs = 0;

      if (this.attentionState !== 'focused') {
        this.attentionState = rawIssue.reason === 'absent' ? 'absent' : 'distracted';
        this.activeIssue = { ...rawIssue };
        if (rawIssue.reason === 'absent') this.absentMs += dt;
        else this.distractedMs += dt;
        this.activeIssueDurationMs += dt;

        const lastEv = this.events[this.events.length - 1];
        if (lastEv) lastEv.durationMs = this.activeIssueDurationMs;

        if (this.activeIssueDurationMs >= effectiveGraceMs) this.speakIssue(rawIssue, now, voiceCooldownMs);
      } else {
        // Dentro da janela de tolerância
        this.addFocus(dt);

        this.pendingIssue = { ...rawIssue };
        this.pendingIssueMs += dt;

        if (this.pendingIssueMs >= effectiveGraceMs) {
          this.attentionState = rawIssue.reason === 'absent' ? 'absent' : 'distracted';
          this.activeIssue = { ...rawIssue };
          this.activeIssueDurationMs = this.pendingIssueMs;
          this.pendingIssue = null;
          this.pendingIssueMs = 0;
          this.currentStreakMs = 0;
          this.distractionCount += 1;

          this.events.push({
            timestamp: now,
            reason: rawIssue.reason,
            label: rawIssue.label,
            detail: rawIssue.detail,
            durationMs: this.activeIssueDurationMs,
          });

          this.callbacks.onLevel1Alert?.({
            ...rawIssue,
            durationMs: this.activeIssueDurationMs,
          });

          this.speakIssue(rawIssue, now, voiceCooldownMs);
        }
      }
    } else {
      this.pendingIssue = null;
      this.pendingIssueMs = 0;

      if (this.attentionState !== 'focused') {
        this.recoveryMs += dt;
        if (this.recoveryMs >= returnDebounceMs) {
          const lastEv = this.events[this.events.length - 1];
          if (lastEv) lastEv.durationMs = this.activeIssueDurationMs;
          this.attentionState = 'focused';
          this.activeIssue = null;
          this.activeIssueDurationMs = 0;
          this.recoveryMs = 0;
          this.addFocus(dt);
        } else {
          if (this.attentionState === 'absent') this.absentMs += dt;
          else this.distractedMs += dt;
          this.activeIssueDurationMs += dt;
          const lastEv = this.events[this.events.length - 1];
          if (lastEv) lastEv.durationMs = this.activeIssueDurationMs;
        }
      } else {
        this.addFocus(dt);
      }
    }

    const snap = this.getSnapshot();
    this.callbacks.onTick?.(snap);
    return snap;
  }

  /** Aviso falado, com a frase que a pessoa escolheu e respeitando a espera entre um e outro. */
  speakIssue(issue, now, cooldownMs) {
    if (!this.config.voiceAlerts) return;
    if (this.lastVoiceAlertAt !== null && now - this.lastVoiceAlertAt < cooldownMs) return;
    this.lastVoiceAlertAt = now;
    const phrase = pickAlertPhrase(
      issue.reason,
      { matched: issue.matched, title: this.lastWindow?.title, process: this.lastWindow?.process },
      this.voiceAlertSeed++,
      this.config.alertPhrases
    );
    this.callbacks.onVoiceAlert?.({ ...issue, phrase, durationMs: this.activeIssueDurationMs });
  }

  getFocusPercent() {
    const tracked = this.focusedMs + this.distractedMs + this.absentMs;
    if (tracked <= 0) return 100;
    return Math.round((this.focusedMs / tracked) * 100);
  }

  getSnapshot() {
    return {
      phase: this.phase,
      attentionState: this.attentionState,
      activeIssue: this.activeIssue,
      activeIssueDurationMs: this.activeIssueDurationMs,
      pendingIssue: this.pendingIssue,
      pendingIssueMs: this.pendingIssueMs,
      elapsedMs: this.elapsedMs,
      breakMs: this.breakMs,
      focusedMs: this.focusedMs,
      distractedMs: this.distractedMs,
      absentMs: this.absentMs,
      unseenMs: this.unseenMs,
      currentStreakMs: this.currentStreakMs,
      bestStreakMs: this.bestStreakMs,
      distractionCount: this.distractionCount,
      pomodorosCompleted: this.pomodorosCompleted,
      phaseRemainingMs: this.phaseRemainingMs,
      focusPercent: this.getFocusPercent(),
      lastVision: this.lastVision,
      lastWindow: this.lastWindow,
      events: this.events.slice(),
      config: this.config,
    };
  }

  buildSessionSummary() {
    return {
      id: this.sessionId || ('f' + Date.now().toString(36)),
      startedAt: this.startedAt || Date.now(),
      endedAt: Date.now(),
      elapsedMs: this.elapsedMs,
      breakMs: this.breakMs,
      focusedMs: this.focusedMs,
      distractedMs: this.distractedMs,
      absentMs: this.absentMs,
      unseenMs: this.unseenMs,
      bestStreakMs: this.bestStreakMs,
      distractionCount: this.distractionCount,
      pomodorosCompleted: this.pomodorosCompleted,
      focusPercent: this.getFocusPercent(),
      studyMode: this.config.studyMode,
      dualMonitor: this.config.dualMonitor,
      useWebcam: this.config.useWebcam,
      useWindowMonitor: this.config.useWindowMonitor,
      pomodoroEnabled: this.config.pomodoroEnabled,
      studyMinutes: this.config.studyMinutes,
      breakMinutes: this.config.breakMinutes,
      events: this.events.map((e) => ({ ...e })),
      researched: [...this.researchTrail.values()]
        .filter((r) => r.durationMs >= 3000)
        .sort((a, b) => b.durationMs - a.durationMs)
        .slice(0, 12)
        .map((r) => ({ ...r, durationMs: Math.round(r.durationMs) })),
    };
  }
}
