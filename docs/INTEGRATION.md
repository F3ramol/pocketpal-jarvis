# Integração técnica com o PocketPal

A integração foi alinhada à estrutura pública atual de `a-ghorbani/pocketpal-ai` consultada em 24/12/2026. O workflow baixa o repositório oficial no momento da compilação e aplica as alterações deste pacote.

## Reutilização dos motores existentes

| Função | Componente reutilizado |
|---|---|
| GGUF local | `llama.rn` / llama.cpp |
| Histórico de conversas | Persistência já existente do PocketPal |
| Loop de agente | `src/services/agent/AgentRunner.ts` |
| Registro de ferramentas | `src/services/talents/TalentRegistry.ts` |
| ASR | Whisper / `whisper.rn` já integrado |
| TTS | Motores TTS já integrados no PocketPal |
| Modo de voz | `useVoiceMode` e `ChatView` existentes |
| Interface | React Native e telas atuais do PocketPal |

O projeto não instala um segundo LLM, Whisper, TTS, gravador ou servidor HTTP. O único motor novo é a ponte nativa de controle do Android. A tela Pals é substituída por uma lista local; o registro padrão deixa de oferecer Web Search e Read URL; as telas de autenticação, compras, PalsHub e servidor API local são retiradas dos pontos de entrada.

## Fluxo de voz e controle

1. O usuário toca na bolha flutuante.
2. O serviço nativo envia um evento ao React Native.
3. `ChatView` encaminha o evento para o callback `onVoiceModePress` já usado pelo modo de voz do PocketPal.
4. PocketPal usa seu ASR local para transcrever a fala e o modelo GGUF selecionado para decidir a próxima ação.
5. O Talent `android_control` chama a ponte Kotlin/AccessibilityService.
6. Depois de uma ação, a ferramenta lê novamente a tela e devolve o estado observado ao modelo.
7. O modelo continua ou responde que terminou.

## Protocolo JSON sem dependência de function calling

O patch estende o `AgentRunner` para aceitar um objeto JSON como resposta textual quando o backend não gerar `tool_calls` nativos. O formato é:

```json
{"tool":"android_control","arguments":{"operation":"open_app","app":"Firefox"}}
```

O runner executa a ferramenta autorizada e devolve o resultado como mensagens comuns de assistente/usuário. Assim, a continuação não depende de o template do modelo entender mensagens `tool` ou tokens especiais de function calling. Se o modelo suportar tool calls nativos, o caminho original do PocketPal continua funcionando.

Respostas que começam com `{` ficam temporariamente em buffer. Se não forem um comando JSON válido para um Talent ativo, são mostradas normalmente como texto.

## Aplicação automática

` scripts/apply-pocketpal-patch.sh `:
- copia os serviços Kotlin, o bridge TypeScript, o cartão de permissões e o Talent;
- registra `AssistantReactPackage` no `MainApplication.kt`;
- mescla permissões, visibilidade de apps e serviços no Manifest existente;
- registra `AndroidControlEngine` no `TalentRegistry`;
- adiciona o fallback JSON ao `AgentRunner`;
- adiciona o cartão de permissões à tela de configurações;
- conecta a bolha ao modo de voz existente via `ChatView`.

O script foi testado duas vezes contra um fixture estrutural do repositório para verificar idempotência e evitar registros duplicados. Isso não equivale a compilar o PocketPal completo.

## Build remoto

O workflow `Build PocketPal Assistant APK` baixa o código oficial, aplica o patch, instala as dependências JavaScript e Android, executa `yarn typecheck` e compila `assembleProdDebug`. O APK é publicado como artefato do GitHub Actions.

O primeiro build real ainda precisa validar a compatibilidade exata com Gradle, Kotlin, Android SDK e TypeScript. Atualizações futuras do repositório oficial podem exigir ajustes nos pontos de integração.

## Escopo local

A inferência, ASR e TTS usados pelo Jarvis são locais. A variante substitui a tela Pals por uma lista local, desregistra as ferramentas Web Search/Read URL, remove os pontos de entrada de PalsHub, autenticação, compras e servidor API local, e compila com `ENABLE_PALSHUB_INTEGRATION=false` e `ENABLE_AUTHENTICATION=false`; o modo offline fica ligado; modelos e vozes precisam ser importados de arquivos locais. Os módulos upstream continuam no repositório para preservar compatibilidade de dependências, mas não são expostos pela interface Jarvis. GGUFs e arquivos de voz precisam estar disponíveis localmente; se necessário, podem ser baixados separadamente antes de usar o Jarvis offline.
