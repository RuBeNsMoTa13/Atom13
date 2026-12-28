/**
 * CAMPO DE CHAVE: colar e conectar. O mesmo na primeira vez e em Ajustes > Chaves.
 * A chave só é guardada depois que o serviço aceita; se der errado, o motivo aparece embaixo do campo.
 */
import { SERVICOS, servicoDaChave } from './modelos.js';
import { avisoDoErro } from './avisos.js';

/** Serviços na ordem em que valem a pena perguntar: a Mistral é a única cuja chave não dá para reconhecer. */
export function opcoesDeServico(web, primeiro = 'mistral') {
  const todos = Object.keys(SERVICOS).filter((s) => s !== 'ollama' && !(web && s === 'custom'));
  return [primeiro, ...todos.filter((s) => s !== primeiro)].map((s) => `<option value="${s}">${SERVICOS[s].nome}</option>`).join('');
}

/** `aoConectar(servico)` roda quando a chave foi aceita. Devolve o formulário. */
export function montarCampoDeChave(app, lugar, aoConectar) {
  lugar.replaceChildren(document.getElementById('campo-chave').content.cloneNode(true));
  const form = lugar.querySelector('form');
  const campo = form.elements.chave;
  const olho = form.querySelector('.campo-chave-olho');
  const qual = form.querySelector('.campo-chave-servico');
  const aviso = form.querySelector('.aviso');
  const enviar = form.querySelector('[type="submit"]');

  const dizer = (texto) => {
    aviso.hidden = !texto;
    aviso.textContent = texto || '';
    campo.classList.toggle('is-erro', !!texto);
  };
  const perguntarServico = (escolhido) => {
    if (qual.hidden) qual.querySelector('select').innerHTML = opcoesDeServico(app.isWeb);
    if (escolhido) qual.querySelector('select').value = escolhido;
    qual.hidden = false;
  };

  olho.addEventListener('click', () => {
    const mostrar = campo.type === 'password';
    campo.type = mostrar ? 'text' : 'password';
    olho.setAttribute('aria-pressed', String(mostrar));
    olho.title = mostrar ? 'Esconder a chave' : 'Mostrar a chave';
    olho.setAttribute('aria-label', olho.title);
    olho.querySelector('use').setAttribute('href', mostrar ? '#i-olho-fechado' : '#i-olho');
  });

  campo.addEventListener('input', () => { dizer(''); qual.hidden = true; });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (enviar.disabled) return;
    const chave = campo.value.trim();
    if (!chave) { dizer('Cole a chave primeiro.'); campo.focus(); return; }
    const servico = qual.hidden ? servicoDaChave(chave) : qual.querySelector('select').value;
    if (!servico) { perguntarServico(); qual.querySelector('select').focus(); return; }

    dizer('');
    enviar.disabled = true;
    enviar.textContent = 'Conectando';
    const res = await app.conectarChave(servico, chave);
    enviar.disabled = false;
    enviar.textContent = 'Conectar';
    if (res.success) {
      campo.value = '';
      qual.hidden = true;
      aoConectar?.(servico);
      return;
    }
    if (res.code === 'chave_recusada') {
      dizer(`${SERVICOS[servico].artigo.toUpperCase()} ${SERVICOS[servico].nome} não aceitou esta chave. Confira se copiou inteira ou crie outra.`);
      if (!servicoDaChave(chave) || servico === 'openai') perguntarServico(servico); // "sk-" serve para mais de um serviço
    } else dizer(avisoDoErro({ provider: servico, ...res }, { web: app.isWeb }).texto);
  });
  return form;
}
