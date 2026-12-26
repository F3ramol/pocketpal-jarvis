# PocketPal Jarvis: assistente de voz local para Android

Toque no botão flutuante, fale, e ele entende, mexe no celular e responde. Tudo com modelos que você baixa e escolhe no PocketPal. Este repositório é um pacote aplicado sobre o [PocketPal oficial](https://github.com/a-ghorbani/pocketpal-ai).

## Novidades da v2

| Pedido | Como ficou |
|---|---|
| Português com nomes em inglês | O reconhecimento fica fixo em português e recebe a lista dos seus apps. "Uatizap" vira WhatsApp. Dá para somar palavras suas nas configurações. |
| Demora para começar a falar | O microfone abre no toque e os modelos carregam enquanto você fala. A voz começa na primeira frase, sem esperar a resposta inteira. Ordens simples ("abre o YouTube", "liga a lanterna") nem passam pelo modelo. |
| Voz pt-BR | Usa a voz brasileira do Android. Também aceita uma voz do PocketPal que fale português, como o Supertonic. |
| Aviso de pouca memória | Aparece uma vez. Depois de aceito, não volta. |
| Controle do Android | Refeito: ele recebe a tela como lista numerada e toca pelo número. Quando o app não aceita o toque normal, faz o gesto na tela. |
| Botão e "island" | Botão animado que muda de cor, e uma pílula no topo: "Estou escutando", "Entendendo", "Tocando em Enviar", "Falando"... |
| App fechado | Escuta, pensa, age e fala sem o PocketPal na tela. |

## Novidades da v3: feita para um modelo pequeno

O modelo só entende o pedido e preenche uma ficha; o código executa e confere cada etapa.

- **Tarefas prontas:** mensagem no WhatsApp, ligação, rota, vídeo, música e busca na Play Store. Ditas de forma clara, nem passam pelo modelo. Se faltar algo, ele pergunta ("Qual João?", "O que eu escrevo?").
- **Vários passos de uma vez:** o modelo pode mandar até 6 passos numa resposta só, em vez de pensar de novo a cada toque. Se um falhar, ele para e olha a tela.
- **Etapas que se ajustam:** todo pedido para mexer no celular vira uma lista de etapas pequenas. A cada passo ele escreve o que vê, diz se a tela combina com a etapa e só pode tocar em itens que estão mesmo na tela; se apareceu algo inesperado, ele reescreve as etapas que faltam. O código não deixa ele parar no meio.
- **Não se perde:** o código anota sozinho o que cada etapa já tentou, o que mudou na tela e quais botões não adiantam (depois de duas vezes, eles saem das opções). Um desvio entra antes das etapas que faltam, sem apagá-las. Se o plano esquecer um nome ou número do pedido, ele planeja de novo.
- **Parar e corrigir:** toque na bolinha no meio de uma tarefa e fale "não, o outro botão" ou "continua". Ele retoma da mesma etapa, por até 30 minutos, mesmo que o Android feche o app.
- **Ler página:** lê o texto de uma página inteira, rolando sozinho, e responde com um resumo.
- **Bloco de notas:** ele anota o plano, o que descobriu e o que falta, e relê tudo a cada passo, em qualquer tarefa. Com "anota que..." a nota fica guardada; dá para ver e editar em **Configurações → Pensar e lembrar**.
- **Decide sozinho:** o modelo escolhe entre conversar e usar o celular, e na mesma resposta já diz o que entendeu e as etapas.
- **Tarefas novas sem APK novo:** edite `src/assistant/recipes/receitas.json` na `main`, aumente `versao` e toque em **Buscar tarefas novas**.
- **Voz:** escolha a voz e arraste a velocidade em **Configurações → Ouvir e falar**.
- **Memória:** a conversa por voz fica no chat "Jarvis (voz)", e ele considera as últimas mensagens. Diga "nova conversa" para recomeçar.

## Compilar sem PC

1. Neste repositório, abra **Actions** → **Build PocketPal Assistant APK** → **Run workflow**.
2. Espere terminar (a v1 levou cerca de 1 hora) e baixe o artefato `pocketpal-jarvis-v5.1`.
3. Instale o APK. Ele usa a mesma chave da v1, então deve atualizar por cima sem apagar os modelos.

O app se chama `com.pocketpalai.jarvis` e fica ao lado do PocketPal da Play Store. Um não enxerga os modelos nem as conversas do outro.

## Primeira configuração

1. Em **Modelos**, baixe ou importe (`+` → **Add Local Model**) um GGUF.
2. Em **Configurações → Ouvir e falar**, baixe o reconhecimento de voz (Whisper). O Small entende melhor nomes em inglês; o Base é mais rápido.
3. No cartão **Jarvis**, no topo da mesma tela, siga o que aparece em **Falta para funcionar**. O que já foi feito vai para **Já configurado**, onde dá para rever.
4. Toque em **Ligar a bolinha**. Pode fechar o PocketPal.

No Android 13 ou mais novo, a Acessibilidade pode aparecer como "configuração restrita" para apps instalados por APK. Abra os detalhes do app, toque em ⋮ e em **Permitir configurações restritas**, e volte.

## Como usar

- **Toque no botão:** ele escuta. Ele percebe quando você termina; tocar de novo encerra antes.
- **Toque enquanto ele fala:** ele para e escuta de novo.
- **Toque enquanto ele age, ou no ✕ da island:** cancela.
- **Segure e arraste:** muda o botão de lugar.

Exemplos: "abre o WhatsApp e manda oi pra Ana", "pesquisa lofi no YouTube", "me acorda às 7 e meia", "coloca um timer de 5 minutos", "clica em Entrar", "quem escreveu Dom Casmurro?".

Antes de enviar, publicar, apagar ou confirmar ele pergunta, e só segue com um "sim" falado ou tocado. Pagamentos, compras e senhas ficam sempre com você. Detalhes em [docs/SAFETY_AND_LIMITS.md](docs/SAFETY_AND_LIMITS.md).

## Limites

- Tarefas com vários passos dependem do modelo. Um modelo pequeno é mais rápido e vai bem nas tarefas prontas, mas erra mais no resto.
- Jogos, vídeos e telas protegidas não mostram seu conteúdo ao Android, então ele não consegue ler nem tocar neles.
- Com **Deixar tudo carregado** ligado, os modelos ocupam memória enquanto o botão estiver ativo. Se o celular fechar o app, desligue essa opção.
- O estado dos testes está em [PROJECT_STATUS.md](PROJECT_STATUS.md).

## Aplicar ao PocketPal

```bash
git clone https://github.com/a-ghorbani/pocketpal-ai.git
./scripts/apply-pocketpal-patch.sh ./pocketpal-ai
```

O script copia os componentes nativos e integra as partes em TypeScript ao código existente. Ele pode ser executado novamente sem duplicar os registros.

## Licença

O código de integração deste pacote é disponibilizado sob MIT. PocketPal e suas dependências mantêm as respectivas licenças e avisos originais.
