/** Textos que já vêm com o modo Gestos. */
export const PASTA_DO_MANUAL = 'Manual do Atom';

/** Fica sempre no começo da lista, com as notas da pessoa ou com as de exemplo. */
export const MANUAL = {
  'Manual do Atom/Gestos com a mão.md': `Deixe a mão inteira aparecer na câmera e use estes quatro formatos:

| | |
|---|---|
| ![indicador esticado e os outros dedos dobrados](/img/gestos/apontar.svg) | **Apontar.** Estique só o indicador. O círculo segue a ponta do dedo. |
| ![indicador parado enquanto um círculo vermelho enche em 1 segundo](/img/gestos/segurar.svg) | **Abrir e voltar.** Deixe o dedo 1 segundo em cima do nome ou do botão, até o círculo encher. |
| ![polegar e indicador encostados, com a mão subindo ou descendo](/img/gestos/arrastar.svg) | **Rolar.** Encoste o polegar no indicador e mova a mão para cima ou para baixo. Vale na lista e na nota. |
| ![mão aberta com os cinco dedos esticados](/img/gestos/abrir.svg) | **Pausar.** Durante a leitura, abra a mão. Feche e abra de novo para continuar. |

Para descansar sem abrir nada, relaxe ou abra a mão. Se a câmera não acha sua mão, ou se ela treme, toque em **Ajustes**, embaixo.`,
  'Manual do Atom/Comandos de voz.md': `Comece a frase com “Atom”. Para dizer o nome de uma nota, “sim” ou “não”, não precisa.

## Na lista
- “Marte” abre a nota ou a pasta com esse nome.
- “Atom, abre Marte” procura em todas as pastas.
- “Atom, lê Marte” abre e já começa a ler.
- “Atom, mais” desce a lista.

Antes de abrir uma nota, o Atom confirma o nome. Responda “sim” ou “não”.

## Com a nota aberta
- “Atom, lê pra mim” começa a leitura.
- “Atom, pausa” e “Atom, continua”.
- “Atom, pula” vai para o próximo trecho.
- “Atom, repete” lê o trecho de novo.
- “Atom, próxima” e “Atom, anterior” trocam de nota.

## A qualquer hora
- “Atom”, seguido da sua pergunta, responde. Precisa de uma chave de IA.
- “Atom, voltar” volta para a lista.
- “Atom, manual” abre este manual.
- “Atom, sair” fecha os Gestos.

## Na Esteira
- “Atom, começar” inicia a corrida.
- “Atom, terminar” mostra o resumo.

Se ele não ouvir, veja se o botão **Voz ligada** está aceso, embaixo.`
};

/** Para treinar a mão e a voz antes de conectar um vault. */
export const NOTAS_DE_EXEMPLO = {
  'Espaço/Lua.md': `A Lua é o único satélite natural da Terra. Ela fica a cerca de 384 mil quilômetros daqui.

## Por que vemos sempre o mesmo lado
Ela gira em torno de si no mesmo tempo em que dá a volta na Terra: pouco mais de 27 dias.`,
  'Espaço/Marte.md': `Marte é o quarto planeta a partir do Sol. Ele é vermelho por causa do óxido de ferro no solo, a mesma ferrugem que vemos na Terra.

## Tamanho
Ele tem mais ou menos metade do diâmetro da Terra.`,
  'Espaço/Sol.md': `O Sol é uma estrela. A luz dele leva cerca de oito minutos para chegar até nós.`,
  'Estudo/Memória.md': `Lembrar por conta própria fixa mais do que reler.

## Como praticar
1. Leia um trecho.
2. Feche a nota.
3. Conte com as suas palavras o que entendeu.`,
  'Estudo/Pausas.md': `Parar alguns minutos entre um bloco de estudo e outro ajuda a manter a atenção.`
};
