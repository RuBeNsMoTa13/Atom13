/**
 * TEXTO SEGURO: o que vem de fora (IA, internet, notas, arquivos, a própria mensagem) pode trazer
 * código escondido. Daqui só sai formatação: nada de script, de evento nem de link que roda código.
 */
const TAGS_OK = new Set(('A P BR HR H1 H2 H3 H4 H5 H6 UL OL LI BLOCKQUOTE PRE CODE STRONG EM B I DEL S SUP SUB ' +
  'TABLE THEAD TBODY TR TH TD DIV SPAN IMG INPUT').split(' '));
const TAGS_FORA = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE', 'SVG', 'MATH', 'NOSCRIPT']);
const SO_FORMATO = /^<\/?(br|b|i|em|strong|s|del|sub|sup)\s*\/?>$/i; // o que a IA usa de verdade no meio do texto
// Atributos que só mudam a aparência, com o valor conferido
const ATRIBUTOS = { TH: ['align', /^(left|right|center)$/], TD: ['align', /^(left|right|center)$/], OL: ['start', /^\d{1,5}$/] };

export const linkSeguro = (url) => /^(https?:\/\/|mailto:|#nota:)/i.test(String(url || ''));
export const imagemSegura = (src) => /^(https:\/\/|\/img\/gestos\/[a-z]+\.svg$)/i.test(String(src || '')); // só links e os desenhos do próprio Atom

export function escapar(t) {
  return String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function trocarAtributos(el, novos) {
  [...el.attributes].forEach((a) => el.removeAttribute(a.name));
  Object.entries(novos).forEach(([k, v]) => el.setAttribute(k, v));
}

/** `imagens: false` troca a imagem por um link: abrir uma imagem sozinho avisa ao site dela que a pessoa leu. */
export function limparHtml(html, { imagens = true } = {}) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const comentarios = doc.createNodeIterator(doc.body, NodeFilter.SHOW_COMMENT);
  for (let c = comentarios.nextNode(); c; c = comentarios.nextNode()) c.remove();
  [...doc.body.querySelectorAll('*')].forEach((el) => {
    const tag = el.tagName.toUpperCase();
    if (TAGS_FORA.has(tag)) { el.remove(); return; }
    if (!TAGS_OK.has(tag)) { el.replaceWith(...el.childNodes); return; }
    if (tag === 'IMG') {
      const src = el.getAttribute('src') || '';
      if (!imagemSegura(src)) { el.remove(); return; }
      const [alt, largura] = (el.getAttribute('alt') || '').split(/\|(?=\d+(?:x\d+)?$)/); // Obsidian: ![texto|350](…)
      if (!imagens) {
        const link = doc.createElement('a');
        link.textContent = alt || 'Ver a imagem';
        trocarAtributos(link, { href: src, target: '_blank', rel: 'noopener noreferrer' });
        el.replaceWith(link);
        return;
      }
      trocarAtributos(el, { src, alt, loading: 'lazy', referrerpolicy: 'no-referrer', ...(largura ? { width: parseInt(largura, 10) } : {}) });
      return;
    }
    if (tag === 'INPUT') { // caixinha de lista de tarefas
      if (el.getAttribute('type') !== 'checkbox') { el.remove(); return; }
      trocarAtributos(el, { type: 'checkbox', disabled: '', ...(el.hasAttribute('checked') ? { checked: '' } : {}) });
      return;
    }
    const href = tag === 'A' ? el.getAttribute('href') || '' : '';
    const [nome, formato] = ATRIBUTOS[tag] || [];
    const valor = nome && el.getAttribute(nome);
    trocarAtributos(el, {
      ...(valor && formato.test(valor) ? { [nome]: valor } : {}),
      ...(linkSeguro(href) ? { href } : {}),
      ...(linkSeguro(href) && !href.startsWith('#') ? { target: '_blank', rel: 'noopener noreferrer' } : {})
    });
  });
  return doc.body.innerHTML;
}

/**
 * Markdown virando página, já limpo. Na conversa e nos arquivos, código solto no meio do texto aparece
 * escrito e a imagem vira link. As notas da pessoa (`notas: true`) mostram a formatação e as imagens delas.
 */
export function markdownSeguro(texto, { notas = false } = {}) {
  if (!texto) return '';
  try {
    if (window.marked) {
      const renderer = new window.marked.Renderer();
      if (!notas) renderer.html = ({ text }) => (SO_FORMATO.test(text.trim()) ? text : escapar(text));
      return limparHtml(window.marked.parse(String(texto), { renderer }), { imagens: notas });
    }
  } catch (e) {
    console.error('Markdown que não deu para formatar:', e);
  }
  return escapar(texto).replace(/\n/g, '<br>');
}
