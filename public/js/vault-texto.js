/**
 * Textos do vault: funções puras (sem tela) para entender, procurar e preparar notas do Obsidian.
 */

const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const VAZIAS = new Set(('a o as os um uma uns umas de do da dos das em no na nos nas e ou que qual quais como onde quando quem ' +
  'para pra pro por com sem sobre me mim eu voce atom isso esse essa este esta ai la meu minha meus minhas seu sua suas ' +
  'nota notas anotacao anotacoes vault obsidian procura procure procurar busca busque buscar pesquisa pesquise pesquisar ' +
  'acha ache achar encontra encontre ver veja olha olhe le leia ler abre abra abrir fala fale diz diga explica explique ' +
  'resume resuma resumo mostra mostre tem tenho escrevi escrito anotei foi ser sao esta estao tudo favor quero').split(' '));

/** A mensagem pede para olhar as notas? (mesma regra de VAULT_MENTION em backend/core/atom.py) */
export function falaDoVault(texto) {
  return /(^|[^a-z])(vault|obsidian|(minhas?|nas) (notas?|anotac(ao|oes)))($|[^a-z])/.test(semAcento(texto));
}

export function palavrasChave(texto) {
  const vistas = new Set();
  return (String(texto || '').match(/[\p{L}\p{N}]{2,}/gu) || []).filter((p) => {
    const k = semAcento(p);
    if (VAZIAS.has(k) || vistas.has(k)) return false;
    vistas.add(k);
    return true;
  });
}

export const nomeDaNota = (path) => String(path).split('/').pop().replace(/\.md$/i, '');
export const pastaDaNota = (path) => String(path).split('/').slice(0, -1).join(' / ');

/** Notas cujo nome ou pasta batem com as palavras, da melhor para a pior. */
export function procurarPorNome(paths, palavras) {
  const termos = palavras.map(semAcento);
  if (!termos.length) return [];
  return paths
    .map((path) => {
      const nome = semAcento(nomeDaNota(path));
      const tudo = semAcento(path);
      const pontos = termos.reduce((n, t) => n + (nome.includes(t) ? 3 : tudo.includes(t) ? 1 : 0), 0);
      return { path, pontos };
    })
    .filter((n) => n.pontos)
    .sort((a, b) => b.pontos - a.pontos || a.path.length - b.path.length)
    .map((n) => n.path);
}

/** Quem liberou todos os repositórios vê primeiro os que têm cara de vault. */
export function vaultsPrimeiro(repos) {
  const cara = (r) => /obsidian|vault|notas|notes|anotac|caderno|segundo-?cerebro|second-?brain|zettel/.test(semAcento(r.name.split('/')[1]));
  return [...repos].sort((a, b) => cara(b) - cara(a));
}

/** Acha a nota de um [[link]]: caminho exato, final do caminho ou só o nome. */
export function acharNota(paths, alvo) {
  const limpo = semAcento(String(alvo).split(/[#^]/)[0].trim().replace(/\.md$/i, ''));
  if (!limpo) return null;
  const alvoDe = (p) => semAcento(p.replace(/\.md$/i, ''));
  return paths.find((p) => alvoDe(p) === limpo)
    || paths.find((p) => alvoDe(p).endsWith('/' + limpo))
    || paths.find((p) => semAcento(nomeDaNota(p)) === limpo.split('/').pop())
    || null;
}

export function semPropriedades(texto) {
  return String(texto || '').replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, '');
}

/** Troca o que só existe no Obsidian por Markdown comum. Blocos de código ficam como estão. */
export function obsidianParaMarkdown(texto) {
  return semPropriedades(texto)
    .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/)
    .map((parte, i) => (i % 2 ? parte : parte
      .replace(/%%[\s\S]*?%%/g, '')
      .replace(/!\[\[[^\]]+\.(png|jpe?g|gif|webp|svg|bmp|mp3|mp4|wav|webm|pdf)[^\]]*\]\]/gi, '')
      .replace(/!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, alvo, apelido) => {
        const destino = encodeURIComponent(alvo.trim()).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'));
        return `[${(apelido || alvo.replace(/^#+/, '')).trim()}](#nota:${destino})`;
      })
      .replace(/^(>\s*)\[!(\w+)\][+-]?[ \t]*(.*)$/gm, (_, seta, tipo, titulo) => `${seta}**${titulo || tipo}**\n>`)
      .replace(/==([^=\n]+)==/g, '**$1**')
      .replace(/(^|[ \t])\^[\w-]+[ \t]*$/gm, '')))
    .join('');
}

// ---------- O QUE VALE LER EM VOZ ALTA ----------
/** Notas que organizam o vault (MOC, modelos, regras para IAs): existem para navegar, não para estudar. */
export function notaDeApoio(path) {
  const partes = String(path).split('/');
  return /^(claude|agents|gemini|readme|copilot-instructions)\.md$/i.test(partes.at(-1))
    || /(^|[^\p{L}])moc([^\p{L}]|$)/iu.test(nomeDaNota(path))
    || partes.slice(0, -1).some((p) => /^(templates?|modelos|_.*)$/i.test(p));
}

/** Seções só de ligação ou controle: aparecem na tela, mas não são lidas. */
export function secaoMuda(titulo) {
  return /^(ligacoes|links|relacionad[oa]s|pecas usadas|v(eja|er) tambem|referencias|fontes?|historico|backlinks|onde aparece nos meus projetos|o que eu errei|correcoes( e relacionados)?)( *[:,(].*)?$/
    .test(limparFala(semAcento(titulo)));
}

/** "Explicação da IA • Hermes • 2026-10-28" só diz quem escreveu; "Analogia • Claude • …" vira "Analogia". */
export function tituloDeQuadro(titulo) {
  const partes = String(titulo).split('•').map((p) => p.trim());
  const assinado = partes.some((p) => /^\d{4}-\d{2}-\d{2}$/.test(p));
  const nome = assinado ? partes.slice(0, -2).join(', ') : partes.join(', ');
  return /^explica[cç][aã]o da ia/i.test(nome) ? '' : nome;
}

/** Tira do texto falado o que só faz sentido para os olhos. */
export function limparFala(texto) {
  return String(texto || '')
    .replace(/https?:\/\/\S+/g, 'link')
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\uFE0F\u200D]/gu, '')
    .replace(/\s*(→|=>|->)\s*/g, ', ')
    .replace(/\s*•\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .replace(/ ([,.;:!?])(?=\s|$)/g, '$1')
    .trim();
}

/** Trechos encaixados de outras notas: ![[Nota#^id]], ![[Nota#Título]] ou ![[Nota]]. */
export function encaixes(texto) {
  return [...String(texto).matchAll(/!\[\[([^\]|#]+)(?:#([^\]|]+))?(?:\|[^\]]*)?\]\]/g)]
    .filter((m) => !/\.(png|jpe?g|gif|webp|svg|bmp|mp3|mp4|wav|webm|pdf)$/i.test(m[1].trim()))
    .map((m) => ({ marca: m[0], nota: m[1].trim(), parte: (m[2] || '').trim() }));
}

/** Pega de uma nota só o pedaço pedido por um encaixe; '' quando não existe. */
export function pedacoDaNota(texto, parte) {
  const corpo = semPropriedades(texto).trim();
  if (!parte) return corpo;
  const linhas = corpo.split(/\r?\n/);
  if (parte.startsWith('^')) {
    const fim = linhas.findIndex((l) => l.trim().endsWith(parte));
    if (fim < 0) return '';
    let ate = fim;
    const sozinho = linhas[fim].trim() === parte;
    if (sozinho) { ate = fim - 1; while (ate >= 0 && !linhas[ate].trim()) ate--; }
    let de = ate;
    while (de > 0 && linhas[de - 1].trim()) de--;
    return linhas.slice(Math.max(de, 0), ate + 1).join('\n').replace(parte, '').trimEnd();
  }
  const de = linhas.findIndex((l) => /^#{1,6}\s/.test(l) && semAcento(l.replace(/^#+\s*/, '').trim()) === semAcento(parte));
  if (de < 0) return '';
  const nivel = linhas[de].match(/^#+/)[0].length;
  const proximo = linhas.findIndex((l, i) => i > de && /^#{1,6}\s/.test(l) && l.match(/^#+/)[0].length <= nivel);
  return linhas.slice(de + 1, proximo < 0 ? undefined : proximo).join('\n').trim();
}

/** Divide um trecho longo em frases curtas: a voz do navegador trava em falas compridas. */
export function emFrases(texto, max = 220) {
  const saida = [];
  let atual = '';
  const guardar = () => { if (atual.trim()) saida.push(atual.trim()); atual = ''; };
  (texto.match(/[^.!?;:]+[.!?;:]*\s*/g) || []).forEach((frase) => {
    if (atual && (atual + frase).length > max) guardar();
    if (frase.length <= max) { atual += frase; return; }
    frase.split(/\s+/).forEach((palavra) => {
      if (atual && (atual + palavra).length > max) guardar();
      atual += palavra + ' ';
    });
  });
  guardar();
  return saida;
}
