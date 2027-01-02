# Integração técnica com o PocketPal

Nenhum motor novo: LLM (`llama.rn`), reconhecimento (`whisper.rn`) e voz são os do PocketPal.

## Do toque à resposta

1. `AssistantOverlayService` (serviço em primeiro plano, tipos `specialUse|microphone`) recebe o toque no botão.
2. `AssistantJsTasks` inicia a tarefa `JarvisSession`, e o próprio React Native se o Android o tiver fechado. É uma tarefa *headless*: sem uma ativa, os timers do JavaScript param em segundo plano.
3. `JarvisSession.ts` abre o microfone na hora. Whisper, modelo e voz carregam em paralelo.
4. `core/endpoint.ts` percebe o fim da fala comparando com o ruído do ambiente.
5. `session/recognizer.ts` transcreve em português com uma janela do tamanho da fala, em vez dos 30 s fixos, e corrige nomes de apps.
6. `core/commands.ts` resolve ordens simples e `recipes/` as tarefas prontas. O resto vai para `session/agent.ts`.
7. Se o pedido tem um caminho aprendido (`core/habits.ts`), `session/replay.ts` o repete. Senão, o modelo rápido diz o tipo do pedido em uma palavra e, na mesma conversa, escreve o conteúdo livremente. Uma gramática do llama.cpp limita só as escolhas (`core/telegram.ts`): a palavra e os comandos possíveis na tela.
8. `core/AndroidActions.ts` executa pela ponte Kotlin e devolve a tela nova ao modelo.
9. `session/voice.ts` fala o texto conforme ele é escrito.

| Pasta | Conteúdo |
|---|---|
| `src/assistant/core` | regras sem React Native: comandos, protocolo, nomes, segurança |
| `src/assistant/session/cycle.ts` | pedido no celular em ciclo: olhar, escolher um número, tocar, comparar |
| `src/assistant/core/view.ts` | a tela em lista numerada; no mesmo lugar, só o que mudou |
| `src/assistant/session/phrase.ts`, `core/grounded.ts` | as frases que o modelo rápido escreve, e a conferência de cada uma |
| `src/assistant/core/examples.ts` | pedidos de exemplo; os mais parecidos vão junto na escolha |
| `src/assistant/session/narrator.ts`, `core/narrate.ts` | o que ele fala enquanto trabalha |
| `src/assistant/session/turn.ts`, `strong.ts` | toda chamada aos dois modelos; o poderoso é um segundo contexto do `llama.rn`, carregado enquanto a pessoa fala |
| `src/assistant/core/choice.ts` | certeza de uma escolha, pelas probabilidades dos tokens (`n_probs`) |
| `src/assistant/core/profile.ts` | o que se sabe da pessoa |
| `src/assistant/session/research.ts`, `src/assistant/search` | pesquisa feita pelo código, escolha das linhas que importam e a frase final, com os números conferidos |
| `src/assistant/core/notebook.ts` | bloco de notas do modelo: rascunho da tarefa e notas guardadas |
| `src/assistant/recipes` | tarefas prontas (`receitas.json`), quem as executa e lista de tarefas |
| `src/assistant/session` | microfone, reconhecimento, agente, voz e a sessão |
| `src/assistant/settings` | cartão de configurações e o que fica salvo |
| `android/.../overlay` | botão, island, serviço e tarefas |
| `android/.../accessibility` | leitura da tela, toque, digitação e rolagem |
| `android/.../bridge` | ponte com o TypeScript e comandos do sistema |

As regras do que é sensível existem em `sensitive.ts` e `ScreenText.kt`; `tests/verify-patch.py` confere se são iguais.

## Controle do Android no chat escrito

O patch estende o `AgentRunner` para aceitar um objeto JSON como resposta textual quando o backend não gerar `tool_calls` nativos. O formato é:

```json
{"tool":"android_control","arguments":{"operation":"open_app","app":"Firefox"}}
```

O runner executa a ferramenta autorizada e devolve o resultado como mensagens comuns de assistente/usuário. Assim, a continuação não depende de o template do modelo entender mensagens `tool` ou tokens especiais de function calling. Se o modelo suportar tool calls nativos, o caminho original do PocketPal continua funcionando.

Respostas que começam com `{` ficam temporariamente em buffer. Se não forem um comando JSON válido para um Talent ativo, são mostradas normalmente como texto.

## O que o patch muda no PocketPal

`scripts/apply-pocketpal-patch.sh` copia os arquivos, registra o pacote nativo, mescla o Manifest, separa o identificador do app e retira da interface o catálogo, a conta, as compras e a busca web. Depois chama `scripts/patch_v2.py`:

- `index.js`: registra as tarefas do Jarvis;
- `ModelStore`, `ASRStore`, `useVoiceMode`: aviso de memória uma vez só;
- `TTSStore`, `ASRStore`: não descarregam em segundo plano enquanto o Jarvis precisa deles;
- modo de voz do app: mesmo reconhecimento do botão, e a voz começa antes;
- `whisper.rn`: passa a respeitar `audioCtx`, que declarava mas ignorava;
- `completionEngines.ts`: devolve as probabilidades que o `llama.rn` calcula e o PocketPal descartava;
- Gradle: versão `-jarvis.17`, só arm64, a biblioteca `org.kiwix:libkiwix:2.7.0` (leitor de `.zim`, GPLv3) e `pickFirsts` para o `libc++_shared.so` que ela também traz.

Por fim, `scripts/patch_v3.py`:

- `App.tsx`: o primeiro início é o guia do OAIJP (`SetupGuide`), e a tela dos Pals sai da gaveta;
- `SidebarContent.tsx`: sai o item dos Pals; `ChatInput.tsx`: o seletor de Pal fica escondido;
- `SettingsScreen.tsx`: as opções do PocketPal só aparecem na aba **Avançado**, e a escolha de idioma dele sai (fica a do OAIJP);
- `en.json`, `pt.json`, `pt_BR.json` e `strings.xml`: o nome vira OAIJP, menos nos textos de doação, Plus e relatório de erro, que vão para o projeto PocketPal;
- `values-en/strings.xml`: a descrição da Acessibilidade em inglês.

Cada troca exige encontrar o trecho esperado; se o PocketPal mudar, o script para e mostra qual foi.

## Testes

- `python3 tests/verify-patch.py`: as partes TypeScript e Kotlin combinam.
- `yarn jest src/assistant`, no PocketPal com o patch.
