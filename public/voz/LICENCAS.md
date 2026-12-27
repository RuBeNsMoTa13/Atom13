# Voz do Atom: o que tem nesta pasta

| Arquivo | O que é | Origem e licença |
|---|---|---|
| `fala.onnx`, `som.onnx` | A voz do Atom, criada a partir da voz do Rubens Mota | Treinada com o [Piper](https://github.com/OHF-Voice/piper1-gpl), partindo da voz [Faber pt-BR](https://huggingface.co/rhasspy/piper-voices) (CC0) e do decodificador da voz LJSpeech (domínio público) |
| `ort.js`, `ort.wasm` | Roda a voz no navegador | [ONNX Runtime Web 1.31.1](https://github.com/microsoft/onnxruntime), MIT |
| `sons.js`, `sons.wasm` | Transforma texto em códigos de som, com os dados do português | [eSpeak NG](https://github.com/espeak-ng/espeak-ng), versão `724808c`, a mesma do piper-tts 1.9.2 que treinou a voz, **GPL-3.0 ou posterior** |
| `fonte-sons/` | O código da ponte com o eSpeak NG e o passo a passo para montar os dois arquivos acima | **GPL-3.0 ou posterior** |
| `fonemas.js`, `fonemas.wasm`, `fonemas.bin` | O mesmo papel, na versão anterior da voz, para comparar | [piper-wasm 1.0.0](https://github.com/diffusionstudio/piper-wasm) (MIT), com o [eSpeak NG](https://github.com/espeak-ng/espeak-ng), **GPL-3.0 ou posterior** |
| `trabalho.js`, `leitura.js` | Juntam as peças acima | Atom |

O eSpeak NG roda como um programa separado: recebe um texto e devolve códigos.
O código-fonte está no endereço acima, o passo a passo está em `fonte-sons/montar.sh`, e o texto da licença em <https://www.gnu.org/licenses/gpl-3.0.html>.
