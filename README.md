# PocketPal Assistant: Jarvis local para Android

Integração Android para o PocketPal oficial. Reutiliza os motores que já existem no app em vez de instalar uma coleção de aplicativos separados.

## O que esta versão adiciona

- **Modelo local:** continua usando o `llama.rn`/`llama.cpp` e os modelos GGUF gerenciados pelo PocketPal.
- **Voz local:** reaproveita o modo de voz, Whisper/`whisper.rn` e os motores TTS já integrados ao PocketPal.
- **Botão flutuante:** bolha Android arrastável, mantida por um foreground service. Tocar nela chama o modo de voz existente.
- **Controle Android:** `AccessibilityService` para ler a árvore acessível, abrir apps, tocar em elementos, preencher campos, rolar e voltar.
- **Agente em JSON:** extensão do `AgentRunner` que aceita uma ação JSON em texto quando o modelo não gera `tool_calls` nativos. Não depende de function calling nativo.
- **Verificação de estado:** depois de cada ação, a ferramenta devolve uma nova leitura da tela para o próximo passo.
- **Configurações:** cartão integrado à tela de configurações do PocketPal para conceder acessibilidade e permissão de sobreposição.
- **Interface local:** a tela de Pals mostra somente assistentes locais; remove da navegação principal o catálogo PalsHub, autenticação, compras e sincronização.
- **Sem ferramentas web:** Web Search e Read URL deixam de ser registrados como ferramentas disponíveis ao modelo.
- **Build remoto:** GitHub Actions compila o APK sem precisar de Android Studio no celular.
- **Modo offline:** o build desativa PalsHub, autenticação e recursos online opcionais; o Jarvis não usa LLM em nuvem nem busca web.

## O que não foi duplicado

Não adiciona outro motor LLM, ASR ou TTS. Não adiciona servidor HTTP, MCP, fallback de nuvem, marketplace ou motor de OCR. O OCR pode ser avaliado depois se algum app não expuser sua interface à Acessibilidade.

## Aplicar ao PocketPal

```bash
git clone https://github.com/a-ghorbani/pocketpal-ai.git
./scripts/apply-pocketpal-patch.sh ./pocketpal-ai
```

O script copia os componentes nativos e integra o Talent, o cartão de permissões, a bolha e o protocolo JSON ao código existente. Ele pode ser executado novamente sem duplicar os registros.

## Compilar sem PC

1. Coloque o conteúdo deste projeto em um repositório GitHub seu (pode ser um repositório vazio).
2. Abra a aba **Actions** desse repositório.
3. Execute **Build PocketPal Assistant APK**.
4. Aguarde o job terminar e baixe o artefato `pocketpal-assistant-prod-debug`.
5. Instale o APK no Android.

O workflow baixa o PocketPal oficial, aplica o patch, instala as dependências e compila `assembleProdDebug`. O APK recebe o identificador `com.pocketpalai.jarvis`, então pode ser instalado ao lado do PocketPal da Play Store sem substituí-lo.

## Primeira configuração no celular

1. Mantenha o PocketPal original instalado e instale o APK Jarvis ao lado dele.
2. Atenção: o Jarvis é outro aplicativo e não herda os arquivos privados nem as conversas do PocketPal original. Isso inclui GGUFs e modelos baixados de ASR/TTS. Se esses arquivos também estiverem em Downloads/armazenamento compartilhado, importe-os no Jarvis. Se existirem somente dentro do armazenamento privado do PocketPal original, será necessário obter outra cópia ou baixá-los novamente. Não desinstale o PocketPal original.
3. Para importar o GGUF, abra Modelos → botão `+` → **Add Local Model** e selecione o arquivo.
4. Entre em Configurações → Jarvis local.
5. Conceda a permissão do botão flutuante e inicie a bolha.
6. Abra as configurações de Acessibilidade do Android e ative **Assistente Jarvis**.
7. Toque em **Criar Jarvis local** para criar o Jarvis pré-configurado. O Talent `Controle do Android` já vem selecionado; escolha o GGUF local.
8. Teste primeiro tarefas simples, como abrir o Firefox e visitar um site público.

## Limitações conhecidas

- A Acessibilidade só controla o que o aplicativo expõe na árvore acessível. Jogos, telas seguras, alguns WebViews, canvas e interfaces personalizadas podem não fornecer elementos utilizáveis.
- O agente não envia mensagens, publica, compra, paga, transfere, exclui, cancela nem confirma ações sensíveis. Essas ações ficam para o usuário.
- O botão flutuante precisa da permissão de sobreposição. O controle de apps precisa do serviço de Acessibilidade ativo.
- O modo JSON é uma extensão do loop existente, mas o comportamento real do Qwen 3.5 4B precisa ser testado no telefone. Modelos podem ignorar instruções ou produzir JSON inválido.
- O build ainda precisa passar pela primeira compilação real. Não afirmamos que o Kotlin/Gradle já foi validado num dispositivo.
- O APK é separado do PocketPal da Play Store para preservar os dados originais. O modelo e as conversas não são migrados automaticamente entre os dois aplicativos.
- A inferência, ASR e TTS são locais. Se precisar obter um GGUF ou arquivos de voz, baixe-os separadamente antes e importe-os; o app Jarvis é compilado em modo offline. Não existe fallback de LLM em nuvem nem ferramenta de busca web no Pal.

## Licença

O código de integração deste pacote é disponibilizado sob MIT. PocketPal e suas dependências mantêm as respectivas licenças e avisos originais.
