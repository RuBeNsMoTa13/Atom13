/**
 * MEU VAULT: cada pessoa conecta o próprio GitHub e o Atom lê as notas Obsidian dela.
 * Só leitura. As notas ficam na memória desta aba; nada vai para o armazenamento do navegador.
 */
import {
  falaDoVault, palavrasChave, procurarPorNome, nomeDaNota, pastaDaNota,
  acharNota, vaultsPrimeiro, obsidianParaMarkdown, semPropriedades, emFrases,
  secaoMuda, tituloDeQuadro, limparFala, encaixes, pedacoDaNota
} from './vault-texto.js';

const ic = (n) => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const NOTAS_NO_CHAT = 3;
const LETRAS_POR_NOTA = 5000;
const LETRAS_NOTA_ANEXADA = 14000;
const LISTA_MAX = 200;
const REPOS_SEM_BUSCA = 8;
const ENCAIXES_MAX = 12;
const MERMAID_URL = 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';
const DIAGRAMA = /^\s*(---[\s\S]*?---\s*)?(%%.*\n\s*)*(graph|flowchart|sequenceDiagram|classDiagram|stateDiagram|erDiagram|gantt|pie|mindmap|timeline|journey|quadrantChart|xychart|gitGraph)\b/;

const TAGS_OK = new Set(('A P BR HR H1 H2 H3 H4 H5 H6 UL OL LI BLOCKQUOTE PRE CODE STRONG EM B I DEL S SUP SUB ' +
  'TABLE THEAD TBODY TR TH TD DIV SPAN IMG').split(' '));
const TAGS_FORA = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE', 'SVG', 'MATH', 'NOSCRIPT']);

/** Uma nota pode trazer HTML colado da internet: só passa formatação, nunca código. */
export function limparHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  [...doc.body.querySelectorAll('*')].forEach((el) => {
    const tag = el.tagName.toUpperCase();
    if (TAGS_FORA.has(tag)) { el.remove(); return; }
    if (!TAGS_OK.has(tag)) { el.replaceWith(...el.childNodes); return; }
    if (tag === 'IMG') {
      const src = el.getAttribute('src') || '';
      if (!/^(https:\/\/|\/img\/gestos\/[a-z]+\.svg$)/i.test(src)) { el.remove(); return; } // só links e os desenhos do próprio Atom
      const [alt, largura] = (el.getAttribute('alt') || '').split(/\|(?=\d+(?:x\d+)?$)/); // Obsidian: ![texto|350](…)
      [...el.attributes].forEach((a) => el.removeAttribute(a.name));
      Object.entries({ src, alt, loading: 'lazy', referrerpolicy: 'no-referrer' }).forEach(([k, v]) => el.setAttribute(k, v));
      if (largura) el.setAttribute('width', parseInt(largura, 10));
      return;
    }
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
    this.diagramId = 0;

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
    }
    return this.notes;
  }

  async note(path) {
    if (!this.cache.has(path)) this.cache.set(path, (await this.api(`note?path=${encodeURIComponent(path)}`)).content);
    return this.cache.get(path);
  }

  /** Texto da nota com os encaixes (![[Outra nota#^trecho]]) já no lugar, como o Obsidian mostra. */
  async noteToRead(path) {
    let text = await this.note(path);
    const pieces = encaixes(text).slice(0, ENCAIXES_MAX);
    if (!pieces.length) return text;
    const notes = await this.loadNotes();
    const texts = await Promise.all(pieces.map(async ({ nota, parte }) => {
      const target = acharNota(notes, nota);
      return target && target !== path ? pedacoDaNota(await this.note(target).catch(() => ''), parte) : '';
    }));
    pieces.forEach(({ marca }, i) => { if (texts[i]) text = text.replace(marca, () => `\n${texts[i]}\n`); });
    return text;
  }

  /** Desenha os diagramas Mermaid; sem internet ou com erro, fica o texto deles. */
  async drawDiagrams(root) {
    const boxes = [...root.querySelectorAll('pre')].filter((pre) => DIAGRAMA.test(pre.textContent));
    if (!boxes.length) return;
    boxes.forEach((pre) => { pre.dataset.diagrama = '1'; });
    try {
      const mermaid = (await import(MERMAID_URL)).default;
      const claro = document.documentElement.dataset.modo === 'claro';
      mermaid.initialize({ startOnLoad: false, suppressErrorRendering: true, securityLevel: 'strict', theme: claro ? 'neutral' : 'dark' });
      for (const pre of boxes) {
        try { // um diagrama com erro fica como texto e não atrapalha os outros
          const { svg } = await mermaid.render(`diagrama-${++this.diagramId}`, pre.textContent);
          pre.innerHTML = svg;
          pre.classList.add('vault-diagrama');
        } catch (e) { console.warn('[VAULT] diagrama', e); }
      }
    } catch (e) { console.warn('[VAULT] diagrama', e); }
  }

  async find(words, limit) {
    const notes = await this.loadNotes();
    const byName = procurarPorNome(notes, words);
    if (byName.length >= limit || !words.length) return byName;
    let byText = [];
    try { byText = (await this.api(`search?q=${encodeURIComponent(words.join(' '))}`)).notes; } catch (e) {}
    return [...new Set([...byName, ...byText.filter((p) => notes.includes(p))])];
  }

  get ready() { return !!(this.status?.connected && this.status.repo && this.status.folders?.length); }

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
      else if (!s.folders.length) await this.showFolders();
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
        await this.showFolders();
      }));
    });
  }

  /** A pessoa libera pasta por pasta; o que fica desligado não aparece, não é pesquisado e não vai para a IA. */
  async showFolders() {
    this.message('Abrindo as pastas…');
    await this.guard(async () => {
      const { folders, allowed, looks_like_vault: looks } = await this.api('folders');
      const total = folders.filter((f) => !f.path.includes('/')).reduce((n, f) => n + f.notes, 0);
      const chosen = new Set(allowed);
      const inside = (path) => folders.filter((f) => path && f.path.startsWith(path + '/'));
      const row = (f, sub) => `
        <label class="vault-folder${sub ? ' is-sub' : ''}">
          <span>${this.esc(f.path ? f.path.split('/').pop() : 'Notas fora de pastas')}</span><small>${f.notes}</small>
          <input type="checkbox" role="switch" data-folder="${this.esc(f.path)}">
        </label>`;
      this.paint(`
        ${looks ? '' : `<div class="vault-warn">
          <p>${total ? '' : 'Não achei nenhuma nota aqui. '}<strong>${this.esc(this.status.repo.split('/')[1])}</strong> não parece um vault do Obsidian.</p>
          <button type="button" class="vault-btn is-main" data-act="change">Escolher outro</button>
        </div>`}
        <div class="vault-pick"><h4>O que o Atom pode ler?</h4><p>O que ficar desligado não aparece, não é pesquisado e não vai para a IA.</p></div>
        <div class="vault-folders">${folders.filter((f) => !f.path.includes('/')).map((f) => {
          const subs = inside(f.path);
          return row(f) + (subs.length ? `<details><summary>${subs.length} ${subs.length === 1 ? 'subpasta' : 'subpastas'}</summary>${subs.map((s) => row(s, true)).join('')}</details>` : '');
        }).join('')}</div>
        <div class="vault-save"><button type="button" class="vault-btn is-main" data-act="save"></button></div>`);
      const boxes = [...this.view.querySelectorAll('[data-folder]')];
      const save = this.view.querySelector('[data-act="save"]');
      const refresh = () => {
        boxes.forEach((b) => {
          const parent = b.dataset.folder.includes('/') ? b.dataset.folder.split('/')[0] : null;
          b.disabled = parent !== null && chosen.has(parent); // já liberada pela pasta de cima
          b.checked = chosen.has(b.dataset.folder) || b.disabled;
        });
        save.disabled = !chosen.size;
        save.textContent = chosen.size ? 'Salvar' : 'Ligue pelo menos uma pasta';
      };
      boxes.forEach((b) => b.addEventListener('change', () => {
        const path = b.dataset.folder;
        if (b.checked) { chosen.add(path); inside(path).forEach((s) => chosen.delete(s.path)); } else chosen.delete(path);
        refresh();
      }));
      refresh();
      this.on('change', () => this.showRepos());
      this.on('save', () => this.guard(async () => {
        await this.api('folders', { folders: [...chosen] });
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
      <input type="search" id="vault-search" class="vault-search" placeholder="Procurar nas notas" aria-label="Procurar nas notas" autocomplete="off" value="${this.esc(this.query)}">
      <div class="vault-list" id="vault-results"></div>
      <div class="vault-foot">
        <span>${this.esc(this.status.repo.split('/')[1])}</span>
        <button type="button" data-act="folders">Pastas liberadas</button>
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
    this.on('folders', () => this.showFolders());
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
      : this.notes.length ? 'Nenhuma nota encontrada.' : 'As pastas liberadas não têm notas.';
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
      const text = await this.noteToRead(path);
      this.open = path;
      this.paint(`
        <div class="vault-note-bar">
          <button type="button" class="vault-btn" data-act="back">${ic('livro')} Notas</button>
          <button type="button" class="vault-btn is-main" data-act="read">${ic('som')} <span>Ler em voz alta</span></button>
          <button type="button" class="vault-btn" data-act="ask">${ic('chat')} Perguntar</button>
        </div>
        <article class="vault-note msg-content">
          ${this.noteHtml(path, text)}
        </article>`);
      this.drawDiagrams(this.view);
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

  noteHtml(path, text) {
    return `<h2 class="vault-note-title">${this.esc(nomeDaNota(path))}</h2>
      <div class="vault-note-body">${limparHtml(this.app.renderMarkdown(this.markdownFor(path, text)))}</div>`;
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
  /**
   * O que ler em voz alta, na ordem da tela. A tela mostra a nota inteira; a voz pula o que é só para
   * organizar o vault: ligações, assinaturas de IA, "O que eu errei". Código e diagrama viram um aviso curto.
   */
  blocks(note = this.view.querySelector('.vault-note')) {
    const out = [];
    let mutedLevel = 0; // nível do título que abriu uma seção muda
    note.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,tr,pre,img').forEach((el) => {
      const level = /^H\d$/.test(el.tagName) ? Number(el.tagName[1]) : 0;
      const box = el.closest('blockquote');
      if (level && !box) {
        if (!mutedLevel || level <= mutedLevel) mutedLevel = secaoMuda(el.textContent) ? level : 0;
      }
      if (mutedLevel) return;
      const boxTitle = box?.firstElementChild?.querySelector('strong')?.textContent || '';
      if (box && secaoMuda(boxTitle)) return;
      const parent = el.parentElement;
      if (parent.closest('pre,p,tr') && el.tagName !== 'IMG') return;
      if (el.tagName === 'P' && el.closest('li')) return;
      const text = this.spokenText(el, box, boxTitle);
      if (/[\p{L}\p{N}]/u.test(text)) out.push({ el, text });
    });
    return out;
  }

  spokenText(el, box, boxTitle) {
    if (el.tagName === 'PRE') return el.dataset.diagrama || DIAGRAMA.test(el.textContent) ? 'Tem um diagrama na tela.' : 'Tem um código na tela.';
    if (el.tagName === 'IMG') return el.alt && el.alt.length < 120 && !/^image?m?$/i.test(el.alt) ? `Imagem na tela: ${limparFala(el.alt)}.` : 'Tem uma imagem na tela.';
    if (el.tagName === 'TR') {
      const cells = [...el.children];
      if (cells.every((c) => c.tagName === 'TH')) return '';
      const heads = [...(el.closest('table')?.querySelectorAll('thead th') || [])];
      return cells.map((c, i) => {
        const head = limparFala(heads[i]?.textContent);
        const cell = limparFala(c.textContent);
        return /[\p{L}\p{N}]/u.test(cell) && (head && i ? `${head}: ${cell}` : cell);
      }).filter(Boolean).join('. ');
    }
    const copy = el.cloneNode(true);
    copy.querySelectorAll('ul,ol,pre,table').forEach((x) => x.remove());
    // Primeira linha de um quadro: o título pode ser só a assinatura de quem escreveu
    if (box && el === box.firstElementChild) {
      const title = copy.querySelector('strong');
      if (title && title.textContent === boxTitle) title.textContent = tituloDeQuadro(boxTitle);
    }
    return limparFala(copy.textContent);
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
      const finished = await this.speakBlock(blocks[i].text, () => this.reading === run);
      blocks[i].el.classList.remove('is-reading');
      if (this.reading !== run) return;
      if (!finished) { this.paused = { path: run.path, index: i }; break; } // Esc, PARAR ou outra fala
    }
    this.reading = null;
    this.setReadButton();
  }

  /** Fala um trecho inteiro; false = foi interrompido. */
  async speakBlock(text, wanted) {
    const { voiceEngine, naturalDown } = this.app.audio;
    const parts = voiceEngine === 'natural' && !naturalDown ? [text] : emFrases(text);
    for (const part of parts) {
      if (!await this.app.audio.speakAndWait(part) || !wanted()) return false;
    }
    return true;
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
    this.app.modos.ir('conversa');
    this.app.chatInput.focus();
  }

  attach(path) {
    this.attached = path;
    if (!this.chip) return;
    this.chip.classList.toggle('hidden', !path);
    this.chip.querySelector('span').textContent = path ? `Nota: ${nomeDaNota(path)}` : '';
  }

  /** Texto das notas que acompanha a mensagem, ou null se ela não tem a ver com o vault. */
  async contextFor(text, note = this.attached) {
    if (!this.ready) {
      return this.status?.configured && /\b(vault|obsidian)\b/i.test(text)
        ? { paths: [], text: '(O vault ainda não está conectado. Diga para a pessoa abrir "Meu vault", conectar o GitHub dela e escolher as pastas.)' }
        : null;
    }
    if (note) {
      const path = note;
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
