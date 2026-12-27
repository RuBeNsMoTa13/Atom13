# Voz do Atom: o que tem nesta pasta

| Arquivo | O que é | Origem e licença |
|---|---|---|
| `fala.onnx`, `som.onnx` | A voz do Atom, criada a partir da voz do Rubens Mota | Treinada com o [Piper](https://github.com/OHF-Voice/piper1-gpl), partindo da voz [Faber pt-BR](https://huggingface.co/rhasspy/piper-voices) (CC0) e do decodificador da voz LJSpeech (domínio público) |
| `ort.js`, `ort.wasm` | Roda a voz no navegador | [ONNX Runtime Web 1.31.1](https://github.com/microsoft/onnxruntime), MIT |
| `fonemas.js`, `fonemas.wasm` | Transforma texto em códigos de som | [piper-wasm 1.0.0](https://github.com/diffusionstudio/piper-wasm) (MIT), que contém o [eSpeak NG](https://github.com/espeak-ng/espeak-ng) (**GPL-3.0 ou posterior**) |
| `fonemas.bin` | Dados do português do eSpeak NG | [eSpeak NG](https://github.com/espeak-ng/espeak-ng), pelo piper-tts 1.9.2, **GPL-3.0 ou posterior** |
| `trabalho.js` | Junta as peças acima | Atom |

O eSpeak NG roda como um programa separado: recebe um texto e devolve códigos.
O código-fonte e o passo a passo para montar o arquivo estão nos endereços acima, e o texto da licença em <https://www.gnu.org/licenses/gpl-3.0.html>.
