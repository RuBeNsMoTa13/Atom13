// Ponte entre o Atom e o eSpeak NG (GPL-3.0 ou posterior): texto em português entra, códigos de som saem.
// Segue o espeakbridge.c do piper1-gpl, o mesmo usado no treino da voz.
#include <espeak-ng/speak_lib.h>
#include <emscripten.h>
#include <stdlib.h>
#include <string.h>

#define TIPO_FRASE 0x00080000

static char *saida = NULL;
static size_t usado = 0, espaco = 0;

static void junta(const char *t) {
    size_t n = strlen(t);
    if (usado + n + 1 > espaco) {
        espaco = (usado + n + 1) * 2;
        saida = realloc(saida, espaco);
    }
    memcpy(saida + usado, t, n + 1);
    usado += n;
}

EMSCRIPTEN_KEEPALIVE int comecar(void) {
    if (espeak_Initialize(AUDIO_OUTPUT_SYNCHRONOUS, 0, "/espeak-ng-data", 0) < 0) return 1;
    return espeak_SetVoiceByName("pt-br") == EE_OK ? 0 : 2;
}

// Uma linha por trecho: sons, tabulação, pontuação, tabulação, 1 se a frase acabou.
EMSCRIPTEN_KEEPALIVE const char *sons(const char *texto) {
    const void *resto = texto;
    usado = 0;
    junta("");
    while (resto != NULL) {
        int fim = 0;
        junta(espeak_TextToPhonemesWithTerminator(&resto, espeakCHARS_AUTO, espeakPHONEMES_IPA, &fim));
        fim &= 0x000FFFFF;
        junta("\t");
        junta(fim == (40 | 0x0000 | TIPO_FRASE) ? "." : fim == (40 | 0x2000 | TIPO_FRASE) ? "?" : fim == (45 | 0x3000 | TIPO_FRASE) ? "!"
            : fim == (20 | 0x1000 | 0x40000) ? "," : fim == (30 | 0x0000 | 0x40000) ? ":" : fim == (30 | 0x1000 | 0x40000) ? ";" : "");
        junta((fim & TIPO_FRASE) ? "\t1\n" : "\t0\n");
    }
    return saida;
}
