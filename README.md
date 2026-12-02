# engenharia-diagnostico-rolamentos

Bancada web de manutenção preditiva e diagnóstico de falhas em rolamentos usando cálculo cinemático (**BPFO, BPFI, BSF, FTF**), filtro passa-banda no domínio da frequência, Transformada de Hilbert e espectro de envelope.

[Abrir a bancada de diagnóstico interativa](https://codetrius.github.io/engenharia-diagnostico-rolamentos/)

## Recursos

- **Geometria de rolamentos:** presets reais (`SKF 6205-2RS`, `SKF 6203`, `SKF 6308`) ou parâmetros personalizados com rotação em RPM.
- **Processamento de sinais (DSP):** FFT radix-2, filtro passa-banda fase-zero, sinal analítico (Hilbert), envelope temporal, RMS, curtose e fator de crista.
- **Diagnóstico automático:** pontuação de energia harmônica (`1×–3×`) no espectro de envelope para identificar falha em pista externa, pista interna, esferas ou gaiola.
- **Entrada flexível:** gerador sintético com SNR configurável ou upload de arquivo CSV.

## Testes

~~~sh
node --test test_diagnostico.mjs
~~~
