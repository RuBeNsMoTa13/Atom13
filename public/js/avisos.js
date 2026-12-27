/**
 * O QUE O ATOM DIZ NA TELA: a frase do que ele está fazendo e, quando algo dá errado, uma frase curta com o
 * botão que resolve. Os códigos de erro vêm de backend/core/erros.py. Testado em tests/test_avisos.mjs.
 */
import { servico } from './modelos.js';

const maiuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const TENTAR = ['Tentar de novo', 'repetir'];
const OUTRO = ['Usar outro modelo', 'modelo'];

/** "em 40 segundos", "em 7 minutos", "em 2 horas" */
export function daquiA(segundos) {
  const quanto = (n, nome) => `em ${n} ${nome}${n === 1 ? '' : 's'}`;
  if (segundos < 90) return quanto(Math.max(1, Math.round(segundos)), 'segundo');
  if (segundos < 5400) return quanto(Math.round(segundos / 60), 'minuto');
  return quanto(Math.round(segundos / 3600), 'hora');
}

const FRASES = {
  sem_chave: (e) => [`Falta a chave ${servico(e.provider, 'd')} para conversar.`, ['Conectar chave', 'chaves']],
  chave_recusada: (e, { chaveDoServidor, web }) => {
    if (!chaveDoServidor) return [`${maiuscula(servico(e.provider))} não aceitou a sua chave.`, ['Trocar a chave', 'chaves']];
    return [`A chave ${servico(e.provider, 'd')} ${web ? 'deste site' : 'do arquivo .env'} não funcionou. Use a sua.`, ['Usar minha chave', 'chaves']];
  },
  limite: (e) => (e.per_day
    ? ['Acabou o uso grátis deste modelo por hoje.', OUTRO, TENTAR]
    : [`Muitas perguntas em pouco tempo. Tente de novo ${e.seconds ? daquiA(e.seconds) : 'daqui a pouco'}.`, TENTAR, OUTRO]),
  limite_do_site: (e) => [`Acabaram as mensagens grátis desta hora. Volte ${daquiA((e.minutes || 60) * 60)} ou use a sua chave.`, ['Usar minha chave', 'chaves']],
  modelo_pago: () => ['Este modelo é pago e a sua chave é do uso grátis.', OUTRO],
  sem_saldo: (e) => [`Acabou o crédito da sua conta ${servico(e.provider, 'n')}.`, OUTRO, TENTAR],
  modelo_indisponivel: () => ['Este modelo não existe mais ou a sua chave não tem acesso a ele.', OUTRO],
  sem_imagem: () => ['Este modelo não enxerga imagens. Escolha outro ou pare de mostrar a tela.', OUTRO, ['Parar de mostrar a tela', 'parar-tela']],
  conversa_longa: () => ['Esta conversa ficou grande demais para o modelo.', ['Nova conversa', 'nova'], OUTRO],
  bloqueado: (e) => [`${maiuscula(servico(e.provider))} não quis responder a esta mensagem. Tente escrever de outro jeito.`],
  vazio: () => ['A resposta veio vazia.', TENTAR, OUTRO],
  interrompida: () => ['A resposta parou no meio.', TENTAR],
  sem_internet: () => ['Você está sem internet. Guardei sua pergunta.', TENTAR],
  servico_fora: (e) => [`${maiuscula(servico(e.provider))} está fora do ar agora.`, TENTAR, OUTRO],
  servidor_fora: (e, { web }) => [web ? 'Não consegui falar com o site do Atom agora.' : 'O programa do Atom fechou no PC. Abra de novo e tente outra vez.', TENTAR],
  ollama_fechado: () => ['O Ollama está fechado. Abra o programa no PC e tente de novo.', TENTAR, OUTRO],
  so_no_pc: () => ['Isso só funciona com o Atom instalado no PC.'],
  sem_fala: () => ['Não entendi o que você falou. Fale de novo, mais perto do microfone.'],
  desconhecido: () => ['Algo deu errado e eu não consegui responder.', TENTAR]
};

/** Erro com nome vira { texto, botoes: [[rótulo, ação]] }. */
export function avisoDoErro(erro, contexto = {}) {
  const e = erro || {};
  const [texto, ...botoes] = (FRASES[e.code] || FRASES.desconhecido)(e, contexto);
  return { texto, botoes };
}

/** A voz do Gemini não saiu e quem fala é a do navegador: por quê e o que fazer. */
export function avisoDaVoz(erro, { testando = false } = {}) {
  const e = erro || {};
  const motivos = {
    sem_chave: ['falta uma chave do Google', ['Trocar a chave', 'chaves']],
    chave_recusada: ['o Google não aceitou a chave', ['Trocar a chave', 'chaves']],
    limite: [e.per_day ? 'acabou o uso grátis de hoje' : 'foram muitas falas em pouco tempo'],
    limite_do_site: ['acabou o uso grátis deste site por agora', ['Trocar a chave', 'chaves']],
    sem_saldo: ['acabou o crédito da sua conta no Google'],
    modelo_indisponivel: ['a sua chave não tem acesso a ela'],
    sem_internet: ['você está sem internet'],
    servidor_fora: ['não consegui falar com o Atom']
  };
  const [motivo, ...botoes] = motivos[e.code] || ['o Google não respondeu'];
  return { texto: `A voz do Gemini falhou: ${motivo}.${testando ? '' : ' Usei a do navegador.'}`, botoes };
}

/** O navegador não deixou usar o microfone, ou ele não existe. */
export function avisoDoMicrofone(nome, { celular = false } = {}) {
  if (nome === 'NotFoundError') {
    return { titulo: 'Não achei nenhum microfone', texto: 'Ligue um microfone ou um fone com microfone e tente de novo.', tentar: 'Tentar de novo' };
  }
  if (nome === 'NotReadableError' || nome === 'AbortError') {
    return { titulo: 'O microfone está ocupado', texto: 'Outro programa está usando o microfone. Feche esse programa e tente de novo.', tentar: 'Tentar de novo' };
  }
  return {
    titulo: 'O microfone está bloqueado',
    texto: `${celular ? 'Toque' : 'Clique'} no cadeado ao lado do endereço do site, depois em Permissões, e ligue o Microfone.`,
    tentar: 'Já liberei'
  };
}

const ROSTOS = {
  ouvindo: 'Ouvindo', pensando: 'Pensando', falando: 'Falando', vendo: 'Vendo a sua tela',
  focado: 'Estudando', alerta: 'Distraído', dormindo: 'Dormindo', confuso: 'Algo deu errado'
};
const EM_USO = ['ouvindo', 'pensando', 'falando', 'vendo', 'focado', 'alerta'];

/** Uma frase só para o que está acontecendo. A mais importante ganha. */
export function fraseDoEstado({ rosto = 'parado', ferramenta = '', semInternet = false, semChave = false, primeiraVez = false, preparando = false, celular = false }) {
  if (ferramenta) return ferramenta;
  if (EM_USO.includes(rosto)) return ROSTOS[rosto];
  if (semInternet) return 'Sem internet';
  if (preparando) return 'Preparando';
  if (semChave && !celular) return primeiraVez ? 'Oi! Vamos começar?' : 'Falta conectar uma chave';
  return ROSTOS[rosto] || (celular ? 'Atom' : 'Pronto para conversar');
}
