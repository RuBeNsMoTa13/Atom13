/**
 * CELULAR OU PC? Um corte só para o app inteiro: tablet em pé e celular deitado usam o jeito do celular.
 * Os CSS usam esta mesma medida; quem mudar aqui muda lá também.
 */
export const CELULAR = '(max-width: 900px), (max-height: 500px)';

const medida = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(CELULAR) : null;

export const celular = () => !!medida?.matches;
export const aoMudarDeTela = (avisar) => medida?.addEventListener?.('change', avisar);

/** Botão com ícone e nome. Só mexe quando muda, para não apagar o que está debaixo do dedo. */
export function rotular(botao, icone, texto) {
  const chave = `${icone} ${texto}`;
  if (botao.dataset.rotulo === chave) return;
  botao.dataset.rotulo = chave;
  botao.innerHTML = `<svg class="ic" aria-hidden="true"><use href="#i-${icone}"/></svg><span></span>`;
  botao.lastElementChild.textContent = texto;
}

/**
 * TELA ACESA enquanto alguém precisa (Foco contando, tela sendo mostrada). O navegador solta a trava
 * quando a pessoa sai da página, então ela é pedida de novo na volta.
 */
const motivos = new Set();
let trava = null;

async function acender() {
  if (trava || !motivos.size || typeof navigator === 'undefined' || !navigator.wakeLock || document.hidden) return;
  try {
    const nova = await navigator.wakeLock.request('screen');
    if (trava || !motivos.size) { nova.release().catch(() => {}); return; }
    trava = nova;
    nova.addEventListener('release', () => { if (trava === nova) trava = null; });
  } catch (e) { /* bateria fraca ou navegador sem suporte: segue sem a trava */ }
}

export function telaAcesa(motivo, sim) {
  if (sim) motivos.add(motivo); else motivos.delete(motivo);
  if (motivos.size) { acender(); return; }
  trava?.release().catch(() => {});
  trava = null;
}

if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!document.hidden) acender(); });
