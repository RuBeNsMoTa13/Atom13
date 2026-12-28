#!/bin/sh
# Monta ../sons.js e ../sons.wasm a partir do eSpeak NG. Precisa de git, cmake e do Emscripten 3.1.74 já ativado.
# Uso: sh montar.sh pasta-de-trabalho
set -e
AQUI=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$1" && cd "$1"
[ -d esp ] || git clone https://github.com/espeak-ng/espeak-ng esp
git -C esp checkout -q 724808c5a83f9ef95fdd0db886ba7ba537ff224a # a mesma versão do piper-tts 1.9.2, que treinou a voz
OPCOES="-DBUILD_SHARED_LIBS=OFF -DUSE_ASYNC=OFF -DUSE_KLATT=OFF -DUSE_LIBPCAUDIO=OFF -DUSE_LIBSONIC=OFF -DUSE_MBROLA=OFF -DUSE_SPEECHPLAYER=OFF"

# Os dados das línguas são feitos pelo próprio eSpeak, montado para este computador
cmake -S esp -B aqui $OPCOES && cmake --build aqui --target data -j4
rm -rf dados && mkdir -p dados/lang/roa dados/lang/gmw
D=aqui/espeak-ng-data
cp $D/phontab $D/phonindex $D/phondata $D/intonations $D/pt_dict $D/en_dict dados/
cp $D/lang/roa/pt* dados/lang/roa/ && cp $D/lang/gmw/en* dados/lang/gmw/

emcmake cmake -S esp -B web $OPCOES -DCMAKE_C_FLAGS="-O3 -D_FILE_OFFSET_BITS=64 -DN_PATH_HOME=4096 -include wchar.h -I$PWD/esp/src/ucd-tools/src/include"
cmake --build web --target espeak-ng -j4 || true # o programa de linha de comando pode falhar: só as bibliotecas importam
emcc -O3 "$AQUI/ponte.c" "$(find web -name libespeak-ng.a)" "$(find web -name libucd.a)" -Iesp/src/include -o sons.js \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker -sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=1048576 \
  -sINCOMING_MODULE_JS_API=wasmBinary,locateFile -sEXPORTED_RUNTIME_METHODS=ccall --embed-file dados@/espeak-ng-data
cp sons.js sons.wasm "$AQUI/.."
