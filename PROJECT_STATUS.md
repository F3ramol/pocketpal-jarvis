# Estado do projeto

**Objetivo:** transformar o PocketPal oficial em um assistente local por voz que também consegue operar aplicativos Android.

## Implementado no patch

- Ponte React Native ↔ Kotlin para AccessibilityService e overlay.
- Serviço de acessibilidade com leitura de texto, descrições, dicas, IDs e estado dos elementos visíveis.
- Ações: abrir aplicativo, tocar em elemento, preencher campo, Enter apenas em campo de endereço/pesquisa, rolar e voltar.
- Proteção inicial: omite campos de senha/PIN/OTP/CVV e bloqueia ações rotuladas como enviar, publicar, comprar, pagar, transferir, excluir, cancelar ou confirmar.
- Bolha flutuante arrastável, com foreground service e broadcast para o React Native.
- Entrada na sessão de voz existente do PocketPal.
- Cartão de permissões dentro da tela real de configurações.
- Talent `android_control` registrado no `TalentRegistry`.
- Fallback de protocolo JSON no `AgentRunner`: o modelo pode responder com `{"tool":"android_control","arguments":{"operation":"read_screen"}}`; o runner executa a ação e devolve o resultado como mensagens comuns, sem depender de tool calls nativos.
- Leitura da tela após ações para verificar o estado real.
- Tela de Pals simplificada para mostrar somente assistentes locais, sem catálogo PalsHub, login, compras ou sincronização.
- Ferramentas Web Search e Read URL removidas do registro padrão de ferramentas do modelo.
- Tela de configurações sem login, compras, servidor API local ou configuração de busca web.
- Workflow GitHub Actions para montar o APK `prodDebug` com PalsHub/autenticação desligados e modo offline habilitado; GGUFs/vozes devem estar disponíveis localmente.
- `applicationIdSuffix ".jarvis"` e nome de app próprios para instalar ao lado da versão Play Store sem sobrescrever dados originais.

## Ainda não validado

- Compilação Kotlin/Gradle contra a revisão atual do PocketPal.
- `yarn typecheck`, lint e testes do repositório completo após aplicar o patch.
- Funcionamento da bolha quando o PocketPal está em segundo plano ou após o Android encerrar o processo.
- Confirmar que nenhuma inicialização residual do upstream tenta sincronizar com PalsHub quando as flags de integração/autenticação e modo offline estão ativadas.
- Validar importação do GGUF no novo pacote `com.pocketpalai.jarvis`; os arquivos privados do app Play Store não são compartilhados entre pacotes.
- Comportamento real do Qwen 3.5 4B Q6_K com o protocolo JSON, latência e consumo de RAM no Moto G75.
- Compatibilidade com interfaces que não expõem nós de acessibilidade.

## Próxima sequência de validação

1. Rodar o workflow e corrigir erros de TypeScript/Kotlin/Gradle.
2. Instalar o APK e ativar as duas permissões.
3. Testar leitura de tela e navegação simples no Firefox.
4. Testar ASR/TTS e o protocolo JSON com Qwen local.
5. Só depois avaliar OCR opcional ou confirmação explícita de ações sensíveis.
