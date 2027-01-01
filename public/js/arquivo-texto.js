/**
 * TEXTO DE UM ARQUIVO SALVO: tira os dados técnicos do começo e do fim para a leitura começar no assunto.
 * Vale também para os arquivos antigos, que tinham uma tabela de metadados. Testado em tests/test_arquivo_texto.mjs.
 */
const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u200D\uFE0F]+\s*/gu;
const PROPRIEDADES = /^\s*---\n([\s\S]*?)\n---\s*(\n|$)/;
const TABELA_ANTIGA = /^\|\s*Metadado\s*\|[^\n]*\n(\|[^\n]*(\n|$))+\s*(---\s*(\n|$))?/m;
const RODAPE_ANTIGO = /\n-{3,}\s*\n\*Documento gerado automaticamente[^\n]*\*\s*$/;

/** Um campo das propriedades. O valor pode vir entre aspas, com \" dentro. */
function campo(propriedades, nome) {
  const achado = new RegExp(`^${nome}:\\s*(.*?)\\s*$`, 'm').exec(propriedades);
  if (!achado) return '';
  try { return String(JSON.parse(achado[1])); } catch (e) { return achado[1].replace(/^["']|["']$/g, ''); }
}

/** { titulo, data, texto }: `texto` já sem o título, que a tela mostra à parte. */
export function lerArquivo(markdown, nomeDoArquivo = '') {
  let texto = String(markdown || '').replace(/\r\n/g, '\n');
  const propriedades = PROPRIEDADES.exec(texto);
  if (propriedades) texto = texto.slice(propriedades[0].length);
  texto = texto.replace(TABELA_ANTIGA, '').replace(/^## (📋\s*)?Resumo Executivo\s*\n/m, '').replace(RODAPE_ANTIGO, '').trim();
  const primeiro = /^# +(.+?)\s*(\n|$)/.exec(texto);
  if (primeiro) texto = texto.slice(primeiro[0].length).trim();
  const titulo = (primeiro ? primeiro[1] : campo(propriedades?.[1] || '', 'title')).replace(EMOJI, '').trim();
  return {
    titulo: titulo || String(nomeDoArquivo).replace(/\.md$/i, '').replace(/^\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d_/, '').replace(/_/g, ' '),
    data: campo(propriedades?.[1] || '', 'date'),
    texto
  };
}

/** O começo do texto, sem marcas, para a lista de arquivos. */
export function comecoDoArquivo(markdown, tamanho = 140) {
  const limpo = lerArquivo(markdown).texto
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[ \t]*([-*+]|\d+\.|>|#+)[ \t]+/gm, '')
    .replace(/^\|?[ :|-]+\|?$/gm, ' ')
    .replace(/[*_`|~]+/g, ' ')
    .replace(EMOJI, '')
    .replace(/\s+/g, ' ')
    .trim();
  return limpo.length > tamanho ? `${limpo.slice(0, tamanho).replace(/\s+\S*$/, '')}…` : limpo;
}

/** Nas listas: "Hoje, 04:10", "Ontem, 21:30" ou "23 de dezembro". */
export function quandoFoi(quando, agora = new Date()) {
  const br = /^(\d{2})\/(\d{2})\/(\d{4})(?:\D+(\d{2}):(\d{2}))?/.exec(quando || '');
  const data = br ? new Date(br[3], br[2] - 1, br[1], br[4] || 0, br[5] || 0) : new Date(quando || NaN);
  if (Number.isNaN(data.getTime())) return '';
  const dia = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dias = Math.round((dia(agora) - dia(data)) / 864e5);
  const hora = br && !br[4] ? '' : `, ${data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  if (dias === 0) return `Hoje${hora}`;
  if (dias === 1) return `Ontem${hora}`;
  return data.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', ...(data.getFullYear() === agora.getFullYear() || (dias > 0 && dias < 180) ? {} : { year: 'numeric' }) });
}

/** "25 de dezembro às 04:10", ou "25/12, 04:10" quando o lugar é apertado (`curta`).
    Aceita data do JavaScript ou o texto "25/12/2026 04:10:00" que o Atom grava. */
export function dataPorExtenso(quando, curta = false) {
  const br = /^(\d{2})\/(\d{2})\/(\d{4})(?:\D+(\d{2}):(\d{2}))?/.exec(quando || '');
  const data = br ? new Date(br[3], br[2] - 1, br[1], br[4] || 0, br[5] || 0) : new Date(quando);
  if (Number.isNaN(data.getTime())) return '';
  const doAno = data.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' };
  return data.toLocaleString('pt-BR', { ...(curta ? { day: '2-digit', month: '2-digit' } : { day: 'numeric', month: 'long' }), ...doAno, ...(br && !br[4] ? {} : { hour: '2-digit', minute: '2-digit' }) });
}
