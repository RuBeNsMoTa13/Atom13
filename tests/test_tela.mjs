// Tela acesa no Foco: a trava é pedida, solta e pedida de novo quando a pessoa volta para a página.
import test from 'node:test';
import assert from 'node:assert/strict';

const pagina = { hidden: false, ouvintes: [], addEventListener(tipo, f) { if (tipo === 'visibilitychange') this.ouvintes.push(f); } };
const voltar = (escondida) => { pagina.hidden = escondida; pagina.ouvintes.forEach((f) => f()); };
const travas = [];
globalThis.document = pagina;
Object.defineProperty(globalThis, 'navigator', {
  value: {
    wakeLock: {
      request: async () => {
        const t = { solta: false, avisar: null, addEventListener(tipo, f) { this.avisar = f; }, async release() { this.solta = true; this.avisar?.(); } };
        travas.push(t);
        return t;
      }
    }
  },
  configurable: true
});
const { telaAcesa } = await import('../public/js/tela.js');
const instante = () => new Promise((ok) => setTimeout(ok, 0));
const presas = () => travas.filter((t) => !t.solta).length;

test('a tela fica acesa enquanto alguém precisa e apaga normal depois', async () => {
  telaAcesa('foco', true);
  telaAcesa('foco', true); // repetir não deixa uma segunda trava presa
  await instante();
  assert.equal(presas(), 1);

  telaAcesa('mostrar', true);
  telaAcesa('foco', false);
  await instante();
  assert.equal(presas(), 1, 'ainda está mostrando a tela');

  telaAcesa('mostrar', false);
  await instante();
  assert.equal(presas(), 0);
});

test('o navegador solta a trava quando a pessoa sai: ela é pedida de novo na volta', async () => {
  telaAcesa('foco', true);
  await instante();
  pagina.hidden = true;
  await travas.find((t) => !t.solta).release();
  voltar(true);
  await instante();
  assert.equal(presas(), 0, 'página escondida não pede');
  voltar(false);
  await instante();
  assert.equal(presas(), 1);
  telaAcesa('foco', false);
  await instante();
  assert.equal(presas(), 0);
});

test('acabou antes de a trava chegar: ela é solta na hora', async () => {
  telaAcesa('foco', true);
  telaAcesa('foco', false);
  await instante();
  assert.equal(presas(), 0);
});
