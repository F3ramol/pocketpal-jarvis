# Estado do projeto

## v10: OAIJP, início guiado e inglês

Verificado por testes automáticos: o início guiado inteiro (idioma, memória do celular e "suficiente/insuficiente", Wikipédia com tamanho e espaço, download pedido ao Android, permissões com motivo, fim), a leitura da lista da Kiwix e a lista conhecida sem internet, as abas Simples e Avançado, o Sobre, a troca para inglês e os comandos rápidos em inglês. O script de patch aplica o nome, tira os Pals e põe as abas no app original sem erro de tipos. O Kotlin compila. Ainda não verificado num celular: o download de 6,6 GB pelo Android, o visual novo (sombras e brilho), a ilha e a voz em inglês.

## v9.4: a Wikipédia na pasta do Jarvis

Corrige o "permission denied" ao abrir um `.zim` escolhido no Download. Verificado por testes automáticos: o cartão mostra a pasta e acha o arquivo nela. O Kotlin compila. Ainda não verificado num celular: abrir o arquivo pela pasta `Android/media/com.pocketpalai.jarvis`.

## v9.3: Wikipédia no celular e raciocínio à vista

Verificado por testes automáticos: a busca na Wikipédia com ferramentas de imitação (juntar as buscas, achar o artigo certo, resumo, falha de busca), o uso pelo laço, o raciocínio mostrado, as chamadas escritas como texto em vários formatos que não são faladas e a voz que não fica para trás. A limpeza do HTML dos artigos foi testada no Kotlin. O Kotlin compila contra a biblioteca real da Kiwix (2.7.0). Ainda não verificado num celular: abrir um `.zim` de 30 GB escolhido pelo seletor do Android, a velocidade da busca nele e o painel de raciocínio na ilha.

## v9.2: tela de bloqueio e contexto

Verificado por testes automáticos: as ferramentas e os dados com o celular bloqueado, bloquear e desbloquear no meio de um pedido, a recusa antiga que não se repete e o contexto de 2048. O Kotlin compila com classes de imitação. Ainda não verificado num celular: a bolinha sobre a tela de bloqueio, o microfone nela e a troca de janela ao desbloquear.

## v9: um modelo, livre

Verificado por testes automáticos, com um modelo de imitação que pede ferramentas: o laço, várias ferramentas numa rodada, a fala em ordem entre rodadas, a pesquisa, a pergunta no meio, o aviso de "pule esta parte", chamadas escritas como texto, o corte do começo da conversa quando enche e a dica de caminho aprendido. TypeScript, ESLint e o Kotlin (com classes de imitação) passam. Ainda não verificado num celular: a chamada de ferramentas do llama.rn com cada modelo, o tempo de pensar antes de agir e o visual novo.

## v8 e v8.1: o ciclo

Verificado por testes automáticos, com tela, microfone e modelos simulados: o ciclo, a numeração da tela, a narração, o fim da fala e a segunda escuta. O Kotlin compila com classes de imitação. Ainda não verificado num celular: o ganho no reconhecimento de voz, os dois modelos carregados juntos, as frases escritas pelo modelo pequeno, o toque repetido quando o app ignora o primeiro, o toque longo e o passar para o lado.

## v3: tarefas prontas, voz e memória

Verificado por testes automáticos, com o Android simulado. Ainda não verificado num celular: o envio pelo WhatsApp, a ligação, a música, a troca de voz e a gravação do chat.

## v2.1: menos espera

- Contas simples, comandos encadeados ("abre X e clica em Y") e comandos diretos não passam pelo modelo.
- O modelo recebe só a parte da tela que importa para o pedido, em vez da lista inteira.
- As esperas depois de cada toque são menores, e comandos diretos não esperam a tela.
- Configurações › Jarvis mostra onde foi o tempo do último pedido.

O ganho num celular ainda não foi medido.

## Verificado na v2

- O patch aplica sobre a revisão fixada do PocketPal (`ae0e943`) e pode ser reaplicado sem mudar nada.
- `yarn typecheck` passa com o patch aplicado.
- Os testes do Jarvis (`src/assistant/__tests__`) passam: comandos, nomes de apps, fim da fala, agente, confirmações e a sessão inteira com microfone e modelo simulados.
- O Kotlin compila contra o Android 16, com classes de imitação no lugar do React Native.
- A mudança no `whisper.rn` aplica sobre a versão 0.7.4.

Testes originais do PocketPal que passam a falhar, de propósito: os que exigem avisar de novo sobre memória, segurar a voz por 1,5 s, detectar o idioma no modo de voz e oferecer busca web, conta e compras. Eles não rodam no workflow.

## Ainda não verificado

- A compilação completa do APK v3 (a da v2 passou no GitHub Actions, e quem usa confirmou que ela responde e mexe na tela).
- Medidas num celular de verdade: tempo até a primeira palavra, qualidade do reconhecimento, consumo de memória e bateria.
- O comportamento de fabricantes que fecham apps em segundo plano.
