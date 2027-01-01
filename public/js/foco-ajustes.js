/**
 * AJUSTES DO FOCO: a lista curta, as telas de cada assunto e o passo a passo de calibrar o olhar.
 * Quem cuida da sessão, da câmera e do que fica guardado é focus-ui.js; aqui só se mostra e se escolhe.
 */
import { FocusStorage, formatDurationMs } from './focus-engine.js';
import { perguntarNaLinha, botao } from './mensagens.js';

const el = (id) => document.getElementById(id);

const RELOGIOS = [
  ['atom', 'Despertador'], ['atom-flip', 'Flip'], ['atom-nixie', 'Nixie'], ['atom-tomate', 'Tomate'], ['atom-ampulheta', 'Ampulheta'],
  ['atom-cronometro', 'Cronômetro'], ['creme', 'Retrô creme'], ['noite', 'Retrô azul-noite'], ['anel', 'Anel'],
];
const SONS = [
  ['auto', 'Do relógio', 'Cada modelo tem o seu som'], ['classico', 'Clássico', 'Dois sinos, o de sempre'], ['grave', 'Grave', 'Sinos mais baixos e lentos'],
  ['agudo', 'Agudo', 'Sinos mais altos e rápidos'], ['campainha', 'Campainha', 'Um sino só, bem rápido'], ['digital', 'Digital', 'Bip de relógio digital'],
  ['suave', 'Suave', 'Sininhos calmos'], ['silencioso', 'Silencioso', 'Só treme, sem som'],
];
const ALVOS = {
  mon1: { titulo: 'Olhe para a tela', depois: 'a tela' },
  notebook: { titulo: 'Olhe para o caderno', depois: 'o caderno' },
  mon2: { titulo: 'Olhe para a outra tela', depois: 'a outra tela' },
};
const TEMPO_PARA_LER_MS = 1200; // entre um passo e outro, para ler o próximo

const segundos = (n) => (n ? `${n} s` : 'na hora');
const nomeDe = (lista, id) => (lista.find(([i]) => i === id) || lista[0])[1];

/** O que aparece à direita de cada linha da lista. */
export function resumoDoFoco(c, { aoVivo = null, ultima = null } = {}) {
  const foco = aoVivo ?? ultima;
  return {
    estudo: c.studyMode === 'pc' ? 'Só PC' : 'PC e caderno',
    pomodoro: c.pomodoroEnabled ? `${c.studyMinutes} / ${c.breakMinutes} min` : 'desligado',
    relogio: nomeDe(RELOGIOS, c.pomodoroClockTheme),
    som: nomeDe(SONS, c.pomodoroAlarmSound),
    avisos: c.voiceAlerts ? 'por voz' : c.soundAlerts ? 'só o bip' : c.browserNotifications ? 'só notificação' : 'desligados',
    janelas: c.useWindowMonitor ? 'ligado' : 'desligado',
    historico: foco == null ? '' : `${foco}% de foco`,
    tolerancia: c.graceSeconds ? `${c.graceSeconds} s distraído` : 'na hora',
    espera: `${c.voiceCooldownSeconds} s`,
    frases: c.alertPhrases ? 'do seu jeito' : 'personalizar',
  };
}

/** Para onde olhar, na ordem, conforme o que a pessoa tem na mesa. */
export const passosDaCalibracao = ({ studyMode, dualMonitor }) => ['mon1', studyMode === 'caderno' && 'notebook', dualMonitor && 'mon2'].filter(Boolean);

/** Onde o rosto está na imagem espelhada que preenche a caixa (object-fit: cover), em pixels. */
export function caixaDoRosto(pontos, video, caixa) {
  if (!pontos?.length || !video.w || !video.h || !caixa.w || !caixa.h) return null;
  const escala = Math.max(caixa.w / video.w, caixa.h / video.h);
  const [larg, alt] = [video.w * escala, video.h * escala];
  const xs = pontos.map((p) => p.x);
  const ys = pontos.map((p) => p.y);
  const [x1, x2, y1, y2] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const folga = (x2 - x1) * larg * 0.12;
  return {
    left: Math.round((1 - x2) * larg - (larg - caixa.w) / 2 - folga),
    top: Math.round(y1 * alt - (alt - caixa.h) / 2 - folga),
    width: Math.round((x2 - x1) * larg + folga * 2),
    height: Math.round((y2 - y1) * alt + folga * 2),
  };
}

export class AjustesDoFoco {
  constructor(foco) {
    this.foco = foco;
    this.painel = el('focus-drawer');
    this.paginas = Object.fromEntries([...this.painel.querySelectorAll('.ajustes-pagina')].map((p) => [p.dataset.pagina, p]));
    this.trilha = ['inicio'];
    this.rodada = 0; // cada passo a passo tem o seu número: o que sobrou do anterior não mexe no novo
    this.ultima = FocusStorage.loadHistory()[0]?.focusPercent ?? null;

    this.painel.querySelectorAll('[data-foco-ir]').forEach((b) => b.addEventListener('click', () => this.ir(b.dataset.focoIr)));
    el('foco-ajustes-voltar').addEventListener('click', () => this.voltar());
    el('calibrar-botao').addEventListener('click', () => this.aoTocarNoPasso?.());
    this.opcoes(el('focus-pomodoro-theme'), RELOGIOS, (id) => foco.escolherRelogio(id));
    this.opcoes(el('focus-alarm-sounds'), SONS, (id) => foco.escolherSom(id));
    ['focus-alarm-volume', 'focus-grace-seconds', 'focus-voice-cooldown'].forEach((id) => el(id).addEventListener('input', () => this.pintarReguas()));
  }

  get aberto() { return this.painel.classList.contains('open'); }
  get pagina() { return this.trilha[this.trilha.length - 1]; }

  /* ---------- abrir, voltar e fechar ---------- */

  abrir() { this.trilha = ['inicio']; this.mostrar(); }

  ir(pagina) { this.trilha.push(pagina); this.mostrar(); }

  /** Volta uma tela. Devolve false quando já está na lista. */
  voltar() {
    if (this.trilha.length < 2) return false;
    this.trilha.pop();
    this.mostrar();
    return true;
  }

  fechou() { this.pararCalibracao(); this.trilha = ['inicio']; }

  mostrar() {
    this.pararCalibracao();
    const atual = this.pagina;
    const anterior = this.trilha[this.trilha.length - 2];
    Object.entries(this.paginas).forEach(([nome, p]) => { p.hidden = nome !== atual; });
    this.painel.classList.toggle('is-dentro', atual !== 'inicio');
    el('foco-ajustes-titulo').textContent = this.paginas[atual].dataset.titulo;
    el('foco-ajustes-voltar').hidden = !anterior;
    if (anterior) el('foco-ajustes-voltar').querySelector('span').textContent = anterior === 'inicio' ? 'Ajustes' : this.paginas[anterior].dataset.curto || this.paginas[anterior].dataset.titulo;
    this.paginas[atual].scrollTop = 0;
    this.pintar();
    if (atual === 'calibrar') this.calibrar();
  }

  /* ---------- pintar ---------- */

  opcoes(caixa, lista, aoEscolher) {
    caixa.replaceChildren(...lista.map(([id, nome, frase]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'linha is-opcao';
      b.dataset.opcao = id;
      b.setAttribute('role', 'radio');
      b.innerHTML = `<span>${nome}${frase ? `<small>${frase}</small>` : ''}</span><i class="bolinha"></i>`;
      b.addEventListener('click', () => { aoEscolher(id); this.pintar(); });
      return b;
    }));
  }

  pintar() {
    const c = this.foco.config;
    const snap = this.foco.engine.getSnapshot();
    const resumo = resumoDoFoco(c, { aoVivo: snap.phase === 'IDLE' ? null : snap.focusPercent, ultima: this.ultima });
    Object.entries(resumo).forEach(([pagina, texto]) => {
      const valor = document.getElementById(`foco-valor-${pagina}`);
      if (valor && valor.textContent !== texto) valor.textContent = texto;
    });
    [['focus-pomodoro-theme', c.pomodoroClockTheme], ['focus-alarm-sounds', c.pomodoroAlarmSound || 'auto']].forEach(([id, escolhido]) => {
      el(id).querySelectorAll('[data-opcao]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.opcao === escolhido)));
    });
    el('foco-webcam-nota').textContent = `${c.useWebcam && snap.phase === 'IDLE' && !this.foco.vision.isRunning() ? 'Abre quando você começar. ' : ''}A imagem não sai deste aparelho`;
    this.pintarReguas();
  }

  pintarReguas() {
    [['focus-alarm-volume', 'foco-volume', (n) => `${n}%`], ['focus-grace-seconds', 'foco-tolerancia', segundos], ['focus-voice-cooldown', 'foco-espera', segundos]].forEach(([id, saida, texto]) => {
      const regua = el(id);
      regua.style.setProperty('--p', `${((regua.value - regua.min) / (regua.max - regua.min)) * 100}%`);
      el(saida).textContent = texto(Number(regua.value));
    });
  }

  /** O histórico mudou: refaz o botão de limpar e o resumo da lista. */
  historicoMudou(lista) {
    this.ultima = lista[0]?.focusPercent ?? null;
    const caixa = el('foco-limpar');
    caixa.hidden = !lista.length;
    const limpar = () => caixa.replaceChildren(botao('Limpar o histórico', () => perguntarNaLinha(caixa, 'Apagar todas as sessões?', () => this.foco.limparHistorico(), limpar)));
    limpar();
    this.pintar();
  }

  /* ---------- calibrar: um alvo de cada vez ---------- */

  async calibrar() {
    const rodada = ++this.rodada;
    const passos = passosDaCalibracao(this.foco.config);
    const valendo = () => rodada === this.rodada;
    this.dizerPasso('Ligando a câmera', 'Um instante.', passos, -1);
    const ligou = await this.foco.turnCameraOn();
    if (!valendo()) return;
    if (!ligou) {
      this.dizerPasso('A câmera não ligou', el('focus-vision-error').textContent || 'Confira se ela está liberada.', passos, -1, ['Tentar de novo', () => this.calibrar()]);
      return;
    }
    el('calibrar-video').srcObject = el('focus-video').srcObject;

    let feitos = 0;
    for (let i = 0; i < passos.length; i++) {
      const resultado = await this.umPasso(passos, i);
      if (!valendo()) return;
      if (resultado === 'sem-rosto') {
        this.dizerPasso('Não vi o seu rosto', 'Fique de frente para a câmera, com luz no rosto.', passos, i, ['Tentar de novo', () => this.calibrar()]);
        return;
      }
      if (resultado === 'feito') feitos += 1;
    }
    if (feitos) this.dizerPasso('Pronto!', 'Já sei para onde você olha quando estuda.', passos, passos.length, ['Calibrar de novo', () => this.calibrar()]);
    else this.dizerPasso('Nada mudou', 'Você pulou todos os passos.', passos, 0, ['Calibrar de novo', () => this.calibrar()]);
  }

  /** Espera a pessoa olhar para um alvo. Devolve 'feito', 'pulou' ou 'sem-rosto'. */
  umPasso(passos, i) {
    return new Promise((acabar) => {
      const fim = (como) => { clearTimeout(this.espera); acabar(como); };
      this.desistir = () => fim('pulou');
      this.dizerPasso(ALVOS[passos[i]].titulo, `Passo ${i + 1} de ${passos.length}. Fique assim 3 segundos.`, passos, i,
        ['Pular esta parte', () => { this.foco.cancelCalibration(); fim('pulou'); }]);
      this.espera = setTimeout(() => {
        el('calibrar-passos').children[i]?.classList.add('is-contando');
        this.foco.startGuidedCalibration(passos[i], (deuCerto) => fim(deuCerto ? 'feito' : 'sem-rosto'));
      }, i ? TEMPO_PARA_LER_MS : TEMPO_PARA_LER_MS / 2);
    });
  }

  dizerPasso(titulo, frase, passos, atual, [rotulo, aoTocar] = []) {
    el('calibrar-titulo').textContent = titulo;
    el('calibrar-frase').textContent = frase;
    el('calibrar-passos').innerHTML = passos.map((_, i) => `<i class="${i < atual ? 'is-feito' : i === atual ? 'is-atual' : ''}"></i>`).join('');
    const faltam = atual >= 0 ? passos.slice(atual + 1).map((p) => ALVOS[p].depois) : [];
    el('calibrar-depois').textContent = faltam.length ? `Depois ele pede para olhar ${faltam.join(' e ')}.` : '';
    el('calibrar-botao').hidden = !rotulo;
    el('calibrar-botao').textContent = rotulo || '';
    this.aoTocarNoPasso = aoTocar;
  }

  pararCalibracao() {
    this.rodada += 1;
    this.desistir?.();
    this.desistir = null;
    this.foco.cancelCalibration();
    el('calibrar-video').srcObject = null;
    el('calibrar-rosto').hidden = true;
  }

  /** A moldura acompanha o rosto enquanto a tela de calibrar está aberta. */
  seguirRosto(amostra) {
    if (this.pagina !== 'calibrar' || !this.aberto) return;
    const video = el('calibrar-video');
    const onde = amostra?.facePresent && caixaDoRosto(amostra.landmarks, { w: video.videoWidth, h: video.videoHeight }, { w: video.clientWidth, h: video.clientHeight });
    const moldura = el('calibrar-rosto');
    moldura.hidden = !onde;
    if (onde) Object.entries(onde).forEach(([lado, n]) => { moldura.style[lado] = `${n}px`; });
  }
}
