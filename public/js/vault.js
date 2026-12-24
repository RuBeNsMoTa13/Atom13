/**
 * MEU VAULT: cada pessoa conecta o próprio GitHub e o Atom lê as notas Obsidian dela.
 * Só leitura. As notas ficam na memória desta aba; nada vai para o armazenamento do navegador.
 */
import {
  falaDoVault, palavrasChave, procurarPorNome, nomeDaNota, pastaDaNota,
  acharNota, vaultsPrimeiro, obsidianParaMarkdown, semPropriedades, emFrases
} from './vault-texto.js';

const ic = (n) => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const NOTAS_NO_CHAT = 3;
const LETRAS_POR_NOTA = 5000;
const LETRAS_NOTA_ANEXADA = 14000;
const LISTA_MAX = 200;
const REPOS_SEM_BUSCA = 8;

const TAGS_OK = new Set(('A P BR HR H1 H2 H3 H4 H5 H6 UL OL LI BLOCKQUOTE PRE CODE STRONG EM B I DEL S SUP SUB ' +
  'TABLE THEAD TBODY TR TH TD DIV SPAN').split(' '));
const TAGS_FORA = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE', 'SVG', 'MATH', 'NOSCRIPT']);

/** Uma nota pode trazer HTML colado da internet: só passa formatação, nunca código. */
export function limparHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  [...doc.body.querySelectorAll('*')].forEach((el) => {
    const tag = el.tagName.toUpperCase();
    if (TAGS_FORA.has(tag)) { el.remove(); return; }
    if (!TAGS_OK.has(tag)) { el.replaceWith(...el.childNodes); return; }
    const href = tag === 'A' ? el.getAttribute('href') || '' : '';
    [...el.attributes].forEach((a) => el.removeAttribute(a.name));
    if (/^(https?:\/\/|mailto:|#nota:)/i.test(href)) {
      el.setAttribute('href', href);
      if (!href.startsWith('#')) { el.target = '_blank'; el.rel = 'noopener noreferrer'; }
    }
  });
  return doc.body.innerHTML;
}

export class VaultController {
  constructor(app) {
    this.app = app;
    this.drawer = document.getElementById('vault-drawer');
    this.view = document.getElementById('vault-view');
    this.chip = document.getElementById('vault-chip');
    this.status = null;
    this.notes = null;
    this.cache = new Map();
    this.query = '';
    this.open = null;        // nota na tela
    this.attached = null;    // nota presa à conversa
    this.reading = null;
    this.viewId = 0;

    document.getElementById('toggle-vault-btn')?.addEventListener('click', () => app.toggleDrawer('vault-drawer'));
    this.chip?.querySelector('button')?.addEventListener('click', () => this.attach(null));
    // Voltou da página do GitHub onde escolhe os repositórios: atualiza a lista sozinho
    window.addEventListener('focus', () => {
      if (this.waitingInstall && this.drawer.classList.contains('open')) this.showRepos();
    });
    this.afterLogin();
  }

  /** O GitHub devolve a pessoa para /?vault=ok; abre a tela certa e limpa o endereço. */
  async afterLogin() {
    await null; // espera o app terminar de se montar
    const url = new URL(location.href);
    const result = url.searchParams.get('vault');
    if (!result) {
      // Descobre em silêncio se já está conectado, para o chat poder usar as notas
      try { await this.loadStatus(); } catch (e) {}
      return;
    }
    url.searchParams.delete('vault');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
    this.loginFailed = result !== 'ok';
    this.app.toggleDrawer('vault-drawer');
  }

  // ---------- SERVIDOR ----------
  async api(path, body, retry = true) {
    let res;
    try {
      res = await fetch(`/api/vault/${path}`, body === undefined ? { cache: 'no-store' } : {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
      });
    } catch (e) {
      throw new Error('Sem conexão agora. Tente de novo.');
    }
    if (res.status === 401 && retry && path !== 'status') {
      // O acesso do GitHub vence a cada 8 horas: renova uma vez e repete
      await this.loadStatus();
      if (this.status.connected) return this.api(path, body, false);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(res.status === 401 ? 'Conecte seu GitHub de novo.' : (data.detail || 'Algo deu errado. Tente de novo.'));
      err.status = res.status;
      throw err;
    }
    return data;
  }

  /** Uma renovação por vez, mesmo com vários pedidos juntos. */
  loadStatus() {
    this.statusCall = this.statusCall || this.api('status')
      .then((s) => {
        this.status = s;
        if (!s.connected) this.forget();
        return s;
      })
      .finally(() => { this.statusCall = null; });
    return this.statusCall;
  }

  forget() {
    this.notes = null;
    this.cache.clear();
    this.open = null;
    this.stopReading();
    this.attach(null);
  }

  async loadNotes() {
    if (!this.notes) {
      const data = await this.api('notes');
      this.notes = data.notes;
      this.truncated = data.truncated;
      this.looksLikeVault = data.looks_like_vault;
    }
    return this.notes;
  }

  async note(path) {
    if (!this.cache.has(path)) this.cache.set(path, (await this.api(`note?path=${encodeURIComponent(path)}`)).content);
    return this.cache.get(path);
  }

  async find(words, limit) {
    const notes = await this.loadNotes();
    const byName = procurarPorNome(notes, words);
    if (byName.length >= limit || !words.length) return byName;
    let byText = [];
    try { byText = (await this.api(`search?q=${encodeURIComponent(words.join(' '))}`)).notes; } catch (e) {}
    return [...new Set([...byName, ...byText.filter((p) => notes.includes(p))])];
  }

  get ready() { return !!(this.status?.connected && this.status.repo); }

  // ---------- TELAS ----------
  esc(text) { return this.app.escapeHtml(String(text ?? '')); }

  paint(html) {
    this.view.innerHTML = html;
    this.view.closest('.drawer-content').scrollTop = 0;
    return ++this.viewId;
  }

  message(text, buttonHtml = '') {
    return this.paint(`<div class="vault-msg"><p>${this.esc(text)}</p>${buttonHtml}</div>`);
  }

  async guard(work) {
    const id = this.viewId;
    try { await work(); } catch (e) {
      if (this.viewId !== id && this.viewId !== id + 1) return; // a pessoa já foi para outra tela
      if (e.status === 401) { this.showConnect(); return; }
      this.message(e.message, '<button type="button" class="vault-btn" data-act="retry">Tentar de novo</button>');
      this.on('retry', () => this.show());
    }
  }

  on(act, fn) {
    this.view.querySelectorAll(`[data-act="${act}"]`).forEach((el) => el.addEventListener('click', () => fn(el)));
  }

  /** Chamado sempre que a gaveta abre. */
  show() {
    if (this.open && this.ready && this.view.querySelector('.vault-note')) return; // volta para onde parou
    this.message('Abrindo…');
    return this.guard(async () => {
      const s = await this.loadStatus();
      if (!s.configured) this.showSoon();
      else if (!s.connected) this.showConnect();
      else if (!s.repo) await this.showRepos();
      else await this.showList();
    });
  }

  showSoon() {
    this.message('A conexão com o GitHub ainda não foi ligada neste Atom.');
  }

  showConnect() {
    const failed = this.loginFailed;
    this.loginFailed = false;
    this.paint(`
      <div class="vault-start">
        ${ic('caderno')}
        <h4>Suas notas do Obsidian no Atom</h4>
        <p>${failed ? 'O login não foi concluído. Tente de novo.' : 'Entre com seu GitHub e escolha o repositório do vault.'}</p>
        <a class="vault-btn is-main" href="/api/vault/login">Conectar GitHub</a>
        <small>O Atom só lê e não guarda suas notas. Ao perguntar ou ouvir, o trecho vai para a IA que você escolheu.</small>
      </div>`);
  }

  async showRepos() {
    this.message('Buscando seus repositórios…');
    await this.guard(async () => {
      const { repos } = await this.api('repos');
      const install = this.esc(this.status.install_url);
      if (!repos.length) {
        this.waitingInstall = true;
        this.paint(`
          <div class="vault-start">
            ${ic('caderno')}
            <h4>Escolha o repositório do vault</h4>
            <p>No GitHub, marque “Only select repositories” e escolha só o do seu vault. Depois volte para cá.</p>
            <a class="vault-btn is-main" href="${install}" target="_blank" rel="noopener">Escolher no GitHub</a>
            <button type="button" class="vault-btn" data-act="check">Já escolhi</button>
          </div>`);
        this.on('check', () => this.showRepos());
        return;
      }
      this.waitingInstall = false;
      this.paint(`
        <p class="vault-hint">Qual destes é o seu vault? O Atom só vai ler o que você escolher.</p>
        ${repos.length > REPOS_SEM_BUSCA ? '<input type="search" id="vault-repo-search" class="vault-search" placeholder="Procurar repositório" aria-label="Procurar repositório" autocomplete="off">' : ''}
        <div class="vault-list">${vaultsPrimeiro(repos).map((r) => `
          <button type="button" class="vault-item" data-act="repo" data-repo="${this.esc(r.name)}">
            <span>${this.esc(r.name.split('/')[1])}</span><small>${r.private ? 'privado' : 'público'}</small>
          </button>`).join('')}</div>
        <div class="vault-foot">
          <a href="${install}" target="_blank" rel="noopener" data-act="more">Outro repositório</a>
          <button type="button" data-act="logout">Desconectar</button>
        </div>`);
      this.view.querySelector('#vault-repo-search')?.addEventListener('input', (e) => {
        const typed = e.target.value.trim().toLowerCase();
        this.view.querySelectorAll('[data-repo]').forEach((el) => { el.hidden = !el.dataset.repo.toLowerCase().includes(typed); });
      });
      this.on('more', () => { this.waitingInstall = true; });
      this.on('logout', () => this.logout());
      this.on('repo', (el) => this.guard(async () => {
        this.message('Abrindo seu vault…');
        await this.api('repo', { repo: el.dataset.repo });
        this.forget();
        await this.loadStatus();
        await this.showList();
      }));
    });
  }

  async showList() {
    this.open = null;
    await this.loadNotes();
    this.paint(`
      ${this.looksLikeVault ? '' : `<div class="vault-warn">
        <p>${this.notes.length ? '' : 'Não achei nenhuma nota aqui. '}<strong>${this.esc(this.status.repo.split('/')[1])}</strong> não parece um vault do Obsidian.</p>
        <button type="button" class="vault-btn is-main" data-act="change">Escolher outro</button>
      </div>`}
      <input type="search" id="vault-search" class="vault-search" placeholder="Procurar nas notas" aria-label="Procurar nas notas" autocomplete="off" value="${this.esc(this.query)}">
      <div class="vault-list" id="vault-results"></div>
      <div class="vault-foot">
        <span>${this.esc(this.status.repo.split('/')[1])}</span>
        <button type="button" data-act="refresh">Atualizar</button>
        <button type="button" data-act="change">Trocar vault</button>
        <button type="button" data-act="logout">Desconectar</button>
      </div>`);
    const input = this.view.querySelector('#vault-search');
    let timer;
    input.addEventListener('input', () => {
      this.query = input.value;
      this.fillList(procurarPorNome(this.notes, this.words()), true);
      clearTimeout(timer);
      timer = setTimeout(() => this.runSearch(), 450);
    });
    this.on('refresh', () => { this.notes = null; this.cache.clear(); this.show(); });
    this.on('change', () => this.showRepos());
    this.on('logout', () => this.logout());
    this.runSearch();
  }

  words() { return this.query.match(/[\p{L}\p{N}]{2,}/gu) || []; }

  async runSearch() {
    const asked = this.query;
    const words = this.words();
    if (!words.length) { this.fillList(this.notes); return; }
    this.fillList(procurarPorNome(this.notes, words), true);
    const found = await this.find(words, LISTA_MAX).catch(() => []);
    if (asked === this.query) this.fillList(found);
  }

  fillList(paths, searching = false) {
    const box = this.view.querySelector('#vault-results');
    if (!box) return;
    if (!this.words().length) paths = this.notes;
    const extra = paths.length > LISTA_MAX || (this.truncated && !this.query)
      ? '<p class="vault-hint">Vault grande: procure pelo nome para ver as outras.</p>' : '';
    const empty = searching ? 'Procurando no texto das notas…'
      : this.notes.length ? 'Nenhuma nota encontrada.' : 'Este repositório não tem notas .md.';
    box.innerHTML = paths.length ? paths.slice(0, LISTA_MAX).map((p) => `
      <button type="button" class="vault-item" data-path="${this.esc(p)}">
        <span>${this.esc(nomeDaNota(p))}</span><small>${this.esc(pastaDaNota(p))}</small>
      </button>`).join('') + extra : `<p class="vault-hint">${empty}</p>`;
    box.querySelectorAll('[data-path]').forEach((el) => el.addEventListener('click', () => this.showNote(el.dataset.path)));
  }

  showNote(path) {
    this.stopReading();
    this.message('Abrindo a nota…');
    return this.guard(async () => {
      const text = await this.note(path);
      this.open = path;
      this.paint(`
        <div class="vault-note-bar">
          <button type="button" class="vault-btn" data-act="back">${ic('livro')} Notas</button>
          <button type="button" class="vault-btn is-main" data-act="read">${ic('som')} <span>Ler em voz alta</span></button>
          <button type="button" class="vault-btn" data-act="ask">${ic('chat')} Perguntar</button>
        </div>
        <article class="vault-note msg-content">
          <h2 class="vault-note-title">${this.esc(nomeDaNota(path))}</h2>
          <div class="vault-note-body">${limparHtml(this.app.renderMarkdown(this.markdownFor(path, text)))}</div>
        </article>`);
      this.on('back', () => { this.stopReading(); this.guard(() => this.showList()); });
      this.on('read', () => (this.reading ? this.stopReading() : this.read()));
      this.on('ask', () => this.ask(path));
      this.view.querySelectorAll('a[href^="#nota:"]').forEach((a) => {
        const target = acharNota(this.notes || [], this.decode(a.getAttribute('href').slice(6)));
        if (!target) { a.replaceWith(a.textContent); return; }
        a.addEventListener('click', (e) => { e.preventDefault(); this.showNote(target); });
      });
    });
  }

  decode(text) { try { return decodeURIComponent(text); } catch (e) { return text; } }

  /** O nome já aparece no topo: tira o título repetido do começo da nota. */
  markdownFor(path, text) {
    const md = obsidianParaMarkdown(text).trimStart();
    const first = md.match(/^#\s+(.+?)\s*(\r?\n|$)/);
    return first && first[1].toLowerCase() === nomeDaNota(path).toLowerCase() ? md.slice(first[0].length) : md;
  }

  async logout() {
    await this.guard(async () => {
      await this.api('logout', {});
      this.forget();
      this.query = '';
      this.status = { ...this.status, connected: false, repo: null };
      this.showConnect();
    });
  }

  // ---------- LER EM VOZ ALTA ----------
  /** Trechos na ordem da tela; uma lista dentro da outra não é lida duas vezes. */
  blocks() {
    return [...this.view.querySelectorAll('.vault-note :is(h1,h2,h3,h4,h5,h6,p,li,tr)')]
      .filter((el) => !el.parentElement.closest('p,tr') && !(el.tagName === 'P' && el.closest('li')))
      .map((el) => {
        const copy = el.cloneNode(true);
        copy.querySelectorAll('ul,ol,pre').forEach((x) => x.remove());
        copy.querySelectorAll('td,th').forEach((x) => x.append(', '));
        return { el, text: copy.textContent.replace(/\s+/g, ' ').trim() };
      })
      .filter((b) => /[\p{L}\p{N}]/u.test(b.text));
  }

  async read() {
    const blocks = this.blocks();
    if (!blocks.length) return;
    const run = { path: this.open };
    this.reading = run;
    this.setReadButton();
    let start = 0;
    if (this.paused?.path === run.path && this.paused.index < blocks.length) start = this.paused.index;
    this.paused = null;
    for (let i = start; i < blocks.length; i++) {
      run.index = i;
      blocks[i].el.classList.add('is-reading');
      blocks[i].el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const { voiceEngine, naturalDown } = this.app.audio;
      const parts = voiceEngine === 'natural' && !naturalDown ? [blocks[i].text] : emFrases(blocks[i].text);
      let finished = true;
      for (const part of parts) {
        finished = await this.app.audio.speakAndWait(part);
        if (!finished || this.reading !== run) break;
      }
      blocks[i].el.classList.remove('is-reading');
      if (this.reading !== run) return;
      if (!finished) { this.paused = { path: run.path, index: i }; break; } // Esc, PARAR ou outra fala
    }
    this.reading = null;
    this.setReadButton();
  }

  stopReading() {
    const run = this.reading;
    if (!run) return;
    this.reading = null;
    this.paused = { path: run.path, index: run.index || 0 };
    this.app.audio.stopSpeaking();
    this.setReadButton();
  }

  setReadButton() {
    const label = this.view.querySelector('[data-act="read"] span');
    if (label) label.textContent = this.reading ? 'Pausar' : this.paused?.path === this.open ? 'Continuar' : 'Ler em voz alta';
  }

  // ---------- CONVERSA ----------
  ask(path) {
    this.attach(path);
    this.app.toggleDrawer('vault-drawer');
    this.app.chatInput.focus();
  }

  attach(path) {
    this.attached = path;
    if (!this.chip) return;
    this.chip.classList.toggle('hidden', !path);
    this.chip.querySelector('span').textContent = path ? `Nota: ${nomeDaNota(path)}` : '';
  }

  /** Texto das notas que acompanha a mensagem, ou null se ela não tem a ver com o vault. */
  async contextFor(text) {
    if (!this.ready) {
      return this.status?.configured && /\b(vault|obsidian)\b/i.test(text)
        ? { paths: [], text: '(O vault ainda não está conectado. Diga para a pessoa abrir "Meu vault" e conectar o GitHub dela.)' }
        : null;
    }
    if (this.attached) {
      const path = this.attached;
      const content = semPropriedades(await this.note(path)).trim();
      const cut = content.length > LETRAS_NOTA_ANEXADA ? '\n(nota cortada: só o começo coube)' : '';
      return { paths: [path], text: `### Nota: ${path}\n${content.slice(0, LETRAS_NOTA_ANEXADA)}${cut}` };
    }
    if (!falaDoVault(text)) return null;
    return this.searchText(palavrasChave(text));
  }

  async searchText(words) {
    const notes = await this.loadNotes();
    const paths = (await this.find(words, NOTAS_NO_CHAT)).slice(0, NOTAS_NO_CHAT);
    if (!paths.length) {
      const names = notes.slice(0, 80).map((p) => `- ${p}`).join('\n');
      return { paths, text: `Nenhuma nota encontrada para "${words.join(' ')}". O vault tem ${notes.length} notas. Algumas:\n${names}` };
    }
    const texts = await Promise.all(paths.map(async (p) =>
      `### Nota: ${p}\n${semPropriedades(await this.note(p)).trim().slice(0, LETRAS_POR_NOTA)}`));
    return { paths, text: texts.join('\n\n') };
  }

  // ---------- MODO LIVE ----------
  /** Função que o Gemini Live chama por voz; roda no navegador, com o acesso da própria pessoa. */
  async liveTool(args) {
    try {
      const { paths, text } = await this.searchText(palavrasChave(args?.assunto));
      return { ok: paths.length > 0, notas: paths, conteudo: text };
    } catch (e) {
      return { ok: false, erro: e.message };
    }
  }
}
