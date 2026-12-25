import test from 'node:test';
import assert from 'node:assert/strict';
import { linkSeguro, imagemSegura, escapar, markdownSeguro } from '../public/js/texto-seguro.js';

test('só abre link de site, de e-mail e de nota', () => {
  ['https://exemplo.com', 'http://exemplo.com', 'mailto:a@b.c', '#nota:Redes'].forEach((u) => assert.ok(linkSeguro(u), u));
  ['javascript:alert(1)', ' javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<b>', 'vbscript:x', 'file:///c:/', '/api/cmd/execute', '', null]
    .forEach((u) => assert.ok(!linkSeguro(u), String(u)));
});

test('só mostra imagem de site seguro ou do próprio Atom', () => {
  assert.ok(imagemSegura('https://exemplo.com/a.png') && imagemSegura('/img/gestos/pinca.svg'));
  ['http://exemplo.com/a.png', 'data:image/svg+xml,<svg>', '/api/researches', '/img/gestos/../x.svg', 'x'].forEach((u) => assert.ok(!imagemSegura(u), u));
});

test('escapar deixa o código como texto', () => {
  assert.equal(escapar('<img src=x onerror="a(\'b\')"> & fim'), '&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt; &amp; fim');
  assert.equal(escapar(null), '');
});

test('sem a biblioteca de Markdown o texto continua inofensivo', () => {
  globalThis.window = {};
  assert.equal(markdownSeguro('oi <img src=x onerror=a()>\nfim'), 'oi &lt;img src=x onerror=a()&gt;<br>fim');
  assert.equal(markdownSeguro(''), '');
  delete globalThis.window;
});
