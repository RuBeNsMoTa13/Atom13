/**
 * MODOS DO ATOM: Conversa, Foco, Gestos e Esteira. Um modo por vez na tela.
 * PC: lista na coluna da esquerda. Celular: aba "Modos" com cartões.
 * O estado fica em body[data-modo-atom] e, no celular, também em body[data-mobile-tab].
 */
import { GestosController } from './gestos.js';
import { celular, aoMudarDeTela } from './tela.js';

/** Modos que usam a tela da câmera, com a mão e a voz. */
const COM_A_MAO = ['gestos', 'esteira'];

export class ModosController {
  constructor(app) {
    this.app = app;
    this.modo = 'conversa';
    this.gestos = new GestosController(app, () => this.ir(this.antesDosGestos));
    this.antesDosGestos = 'conversa';

    document.querySelectorAll('[data-ir-modo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        // Trocar de modo no meio da corrida mostra o resumo antes, como o Terminar
        const { esteira } = this.gestos;
        if (esteira.correndo) { if (btn.dataset.irModo !== 'esteira') esteira.terminar(); if (esteira.vista !== 'inicio') return; }
        this.ir(btn.dataset.irModo);
      });
    });
    document.querySelectorAll('[data-mobile-tab]').forEach((btn) => {
      if (btn !== document.body) btn.addEventListener('click', () => this.tocarAba(btn.dataset.mobileTab));
    });
    document.getElementById('modo-voltar')?.addEventListener('click', () => this.mostrarLista());
    document.getElementById('foco-ajustes-btn')?.addEventListener('click', () => app.toggleDrawer('focus-drawer'));

    // Webcam do Foco: embaixo da lista no PC, no começo da tela no celular
    this.dock = document.getElementById('focus-cam-dock');
    aoMudarDeTela(() => this.posicionarWebcam());
    this.posicionarWebcam();
    this.pintar('chat');
  }

  get comAMao() { return COM_A_MAO.includes(this.modo); }

  posicionarWebcam() {
    const casa = document.querySelector(celular() ? '.hud-cockpit' : '.hud-telemetry-panel');
    if (this.dock && casa && this.dock.parentElement !== casa) casa.append(this.dock);
  }

  tocarAba(aba) {
    if (aba === 'mais') { this.app.alternarMenuMais(); return; }
    if (aba === 'chat') { this.ir('conversa'); return; }
    // Aba Modos: sessão de foco em andamento volta direto para ela
    const emSessao = this.app.focus.engine.phase !== 'IDLE';
    if (this.modo === 'conversa' && document.body.dataset.mobileTab === 'chat' && emSessao) this.ir('foco');
    else this.mostrarLista();
  }

  mostrarLista() { this.ir('conversa', 'modos'); }

  alternar(modo) { this.ir(this.modo === modo ? 'conversa' : modo); }

  ir(modo, aba = modo === 'conversa' ? 'chat' : 'modos') {
    const antes = this.modo;
    if (antes !== modo) {
      if (COM_A_MAO.includes(modo) && !COM_A_MAO.includes(antes)) this.antesDosGestos = antes;
      this.modo = modo;
      this.app.fecharGavetas();
      this.app.fecharLeitura();
      this.app.audio.playToolBeep();
    }
    this.pintar(aba);
    const [tinha, tem] = [antes, modo].map((m) => COM_A_MAO.includes(m));
    if (tinha && !tem) this.gestos.sair();
    if (!tinha && tem) this.gestos.entrar(modo);
    else if (tem && antes !== modo) this.gestos.trocar(modo);
    this.app.focus.syncCameraPlacement();
  }

  pintar(aba) {
    document.body.dataset.modoAtom = this.modo;
    document.body.dataset.mobileTab = aba;
    document.querySelectorAll('.modos-lista [data-ir-modo]').forEach((b) => {
      const ativo = b.dataset.irModo === this.modo;
      b.classList.toggle('is-active', ativo);
      if (ativo) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
    document.querySelectorAll('.mobile-tab').forEach((b) => b.classList.toggle('is-active', b.dataset.mobileTab === aba));
  }
}
