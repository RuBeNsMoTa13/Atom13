import test from 'node:test';
import assert from 'node:assert/strict';
import { Corrida, Postura, contarPassos, lerCorpo, velocidade, relogio } from '../public/js/esteira-logica.js';

const ASPECTO = 9 / 16;
/** Corpo como a câmera entrega: ombros a `y`, sobe e desce `balanco` larguras de ombro. */
const pontos = ({ y = 0.6, torto = 0, pescoco = 0.65, visibilidade = 1 } = {}) => {
  const p = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: visibilidade }));
  const largura = 0.6 * ASPECTO;
  const dy = Math.tan(torto * Math.PI / 180) * largura;
  p[11] = { x: 0.8, y: y + dy / 2, visibility: visibilidade };
  p[12] = { x: 0.2, y: y - dy / 2, visibility: visibilidade };
  p[0] = { x: 0.5, y: y - pescoco * largura, visibility: visibilidade };
  return p;
};
/** Anda por `segundos` a `ritmo` passos/min, lendo a câmera 10 vezes por segundo com ruído. */
const andar = (corrida, relogio, segundos, ritmo, { balanco = 0.05, corpo = {}, sumiu = false, apontando = false } = {}) => {
  for (let i = 0; i < segundos * 10; i++) {
    relogio.t += 90 + (i * 7) % 21;
    const y = 0.6 + balanco * 0.34 * Math.sin(2 * Math.PI * ritmo / 60 * relogio.t / 1000) + 0.001 * Math.sin(i * 12.9898);
    corrida.passo(sumiu ? null : lerCorpo(pontos({ y, ...corpo }), ASPECTO), relogio.t, apontando);
  }
};

test('conta os passos andando e correndo', () => {
  for (const ritmo of [80, 107, 130, 154, 180]) {
    const r = { t: 0 };
    const c = new Corrida();
    andar(c, r, 12, ritmo);
    assert.ok(Math.abs(c.passos - ritmo) <= 2, `${ritmo} virou ${c.passos}`);
  }
});

test('mudar a velocidade no meio aparece sozinho em poucos segundos', () => {
  const r = { t: 0 };
  const c = new Corrida();
  andar(c, r, 20, 107);
  assert.ok(Math.abs(c.kmh - 4.5) < 0.3);
  andar(c, r, 7, 154);
  assert.ok(Math.abs(c.kmh - 11) < 0.6, String(c.kmh));
  andar(c, r, 7, 107);
  assert.ok(Math.abs(c.kmh - 4.5) < 0.3, String(c.kmh));
});

test('parado não soma distância nem estraga a média', () => {
  const r = { t: 0 };
  const c = new Corrida();
  andar(c, r, 15, 100, { balanco: 0 });
  assert.equal(c.passos, 0);
  assert.equal(c.km, 0);
  andar(c, r, 15, 107);
  andar(c, r, 8, 107, { balanco: 0 });
  assert.equal(c.passos, 0);
  const { km, media } = c;
  andar(c, r, 10, 107, { balanco: 0 });
  assert.equal(c.km, km);
  assert.equal(c.media, media);
});

test('sair da câmera por pouco tempo mantém o ritmo; por muito tempo, pausa', () => {
  const r = { t: 0 };
  const c = new Corrida();
  andar(c, r, 12, 107);
  andar(c, r, 20, 107, { sumiu: true });
  assert.ok(c.passos > 100);
  andar(c, r, 15, 107, { sumiu: true });
  assert.equal(c.passos, 0);
});

test('celular travado não inventa distância', () => {
  const r = { t: 0 };
  const c = new Corrida();
  andar(c, r, 12, 154);
  const antes = c.km;
  r.t += 600000;
  andar(c, r, 0.1, 154);
  assert.ok(c.km - antes < 0.01);
});

test('aparelho lento: faltar leitura não vira "parado", e a tela sabe que está lento', () => {
  const lento = (corrida, relogio, segundos, ritmo, passoMs) => {
    for (const fim = relogio.t + segundos * 1000; relogio.t < fim;) {
      relogio.t += passoMs;
      const y = 0.6 + 0.017 * Math.sin(2 * Math.PI * ritmo / 60 * relogio.t / 1000);
      corrida.passo(lerCorpo(pontos({ y }), ASPECTO), relogio.t);
    }
  };
  const r = { t: 0 };
  const c = new Corrida();
  andar(c, r, 12, 107);
  lento(c, r, 6, 107, 280); // umas 18 leituras na janela
  assert.ok(Math.abs(c.passos - 107) <= 2, 'segura o ritmo de antes');
  lento(c, r, 6, 107, 280);
  assert.equal(c.lenta, true);
  andar(c, r, 8, 107);
  assert.equal(c.lenta, false);
  assert.ok(Math.abs(c.passos - 107) <= 2);

  const desdeOComeco = new Corrida();
  lento(desdeOComeco, r, 15, 107, 280);
  assert.equal(desdeOComeco.passos, 0);
  assert.equal(desdeOComeco.lenta, true);

  for (const ritmo of [107, 130, 154]) {
    const seis = new Corrida();
    lento(seis, r, 15, ritmo, 170); // umas seis leituras por segundo ainda bastam
    assert.ok(Math.abs(seis.passos - ritmo) <= 3, `${ritmo} virou ${seis.passos}`);
    assert.equal(seis.lenta, false);
  }
});

test('distância acompanha a velocidade, e corrigir ensina a próxima corrida', () => {
  const r = { t: 0 };
  const c = new Corrida();
  andar(c, r, 366, 154);
  assert.ok(Math.abs(c.km - 1.1) < 0.05, String(c.km));
  const ajuste = c.corrigir(0.8);
  assert.ok(Math.abs(c.km - 0.8) < 1e-9);
  assert.ok(Math.abs(velocidade(154, ajuste) - 11 * 0.8 / 1.1) < 0.5);
  assert.equal(velocidade(107, ajuste), velocidade(107)); // andar não muda por causa da corrida
});

test('corrigir várias vezes seguidas chega ao mesmo lugar', () => {
  const uma = new Corrida();
  const varias = new Corrida();
  for (const c of [uma, varias]) andar(c, { t: 0 }, 60, 154);
  const alvo = uma.km * 1.3;
  uma.corrigir(alvo);
  varias.corrigir(varias.km * 0.8);
  varias.corrigir(varias.km * 1.4);
  varias.corrigir(alvo);
  assert.ok(Math.abs(uma.ajuste.correndo - varias.ajuste.correndo) < 1e-9);
});

test('postura compara com o normal da pessoa, mesmo com o celular torto', () => {
  const r = { t: 0 };
  const c = new Corrida();
  andar(c, r, 40, 107, { corpo: { torto: 6 } });
  assert.equal(c.postura.aviso, null);
  andar(c, r, 15, 107, { corpo: { torto: 14 } });
  assert.equal(c.postura.aviso, 'ombro-esquerdo');
  andar(c, r, 10, 107, { corpo: { torto: 6 } });
  assert.equal(c.postura.aviso, null);
  andar(c, r, 15, 107, { corpo: { torto: 6, pescoco: 0.4 } });
  assert.equal(c.postura.aviso, 'cabeca');
  assert.deepEqual(c.postura.vezes, { ombro: 1, cabeca: 1 });
});

test('levantar a mão para apontar não vira aviso de postura', () => {
  const r = { t: 0 };
  const c = new Corrida();
  andar(c, r, 40, 107);
  andar(c, r, 15, 107, { corpo: { torto: -15 }, apontando: true });
  assert.equal(c.postura.aviso, null);
});

test('ombros escondidos ou longe não valem; relógio passa de uma hora', () => {
  assert.equal(lerCorpo(null, 1), null);
  assert.equal(lerCorpo(pontos({ visibilidade: 0.2 }), ASPECTO), null);
  assert.equal(contarPassos([]), null);
  assert.equal(new Postura().aviso, null);
  assert.equal(relogio(251000), '4:11');
  assert.equal(relogio(3725000), '1:02:05');
});
