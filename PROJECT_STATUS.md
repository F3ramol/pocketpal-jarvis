# Estado do projeto

## Verificado na v2

- O patch aplica sobre a revisão fixada do PocketPal (`ae0e943`) e pode ser reaplicado sem mudar nada.
- `yarn typecheck` passa com o patch aplicado.
- Os testes do Jarvis (`src/assistant/__tests__`) passam: comandos, nomes de apps, fim da fala, agente, confirmações e a sessão inteira com microfone e modelo simulados.
- O Kotlin compila contra o Android 16, com classes de imitação no lugar do React Native.
- A mudança no `whisper.rn` aplica sobre a versão 0.7.4.

Testes originais do PocketPal que passam a falhar, de propósito: os que exigem avisar de novo sobre memória, segurar a voz por 1,5 s, detectar o idioma no modo de voz e oferecer busca web, conta e compras. Eles não rodam no workflow.

## Ainda não verificado

- A compilação completa do APK v2.
- O uso num celular de verdade: tempo até a primeira palavra, qualidade do reconhecimento, consumo de memória e bateria.
- O comportamento de fabricantes que fecham apps em segundo plano.
