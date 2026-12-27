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

- **Tarefas prontas:** rota, vídeo, música e busca na Play Store. Ditas de forma clara, nem passam pelo modelo. Se faltar algo, ele pergunta ("Para onde?").
- **Vários passos de uma vez:** o modelo pode mandar até 6 passos numa resposta só, em vez de pensar de novo a cada toque. Se um falhar, ele para e olha a tela.
- **Etapas que se ajustam:** todo pedido para mexer no celular vira uma lista de etapas pequenas. Ele age primeiro e só pode tocar em itens que estão mesmo na tela. Só quando o código vê um motivo (nada mudou, apareceu algo novo) ele pode mudar as etapas que faltam. Etapas óbvias, como abrir um app, nem passam pelo modelo.
- **Não se perde:** o código anota sozinho o que cada etapa já tentou, o que mudou na tela e quais botões não adiantam (depois de duas vezes, eles saem das opções). Um desvio entra antes das etapas que faltam, sem apagá-las. Se o plano esquecer um nome ou número do pedido, ele planeja de novo.
- **Não finge:** uma etapa só conta como feita se ele agiu ou se a tela mostra. Ler a tela não conta, e ele nunca diz "Pronto" sem ter mexido em nada.
- **Parar e corrigir:** toque na bolinha no meio de uma tarefa e fale "não, o outro botão" ou "continua". Ele retoma da mesma etapa, por até 30 minutos, mesmo que o Android feche o app.
- **Ler página:** lê o texto de uma página inteira, rolando sozinho, e responde com um resumo.
- **Bloco de notas:** ele anota o plano, o que descobriu e o que falta, e relê tudo a cada passo, em qualquer tarefa. Com "anota que..." a nota fica guardada; dá para ver e editar em **Configurações → Pensar e lembrar**.
- **Tarefas novas sem APK novo:** edite `src/assistant/recipes/receitas.json` na `main`, aumente `versao` e toque em **Buscar tarefas novas**.
- **Voz:** escolha a voz e arraste a velocidade em **Configurações → Ouvir e falar**.
- **Memória:** a conversa por voz fica no chat "Jarvis (voz)", e ele considera as últimas mensagens. Diga "nova conversa" para recomeçar.

## Novidades da v7: dois modelos, modo offline e aprendizado

- **Dois modelos:** o **rápido** faz quase tudo. O **poderoso** é opcional, só carrega quando o código vê motivo (pedido difícil, plano que esqueceu algo, etapa travada, dúvida, número inventado) e sai da memória no fim da conversa. Se não couber ou falhar, o rápido continua sozinho e as configurações dizem por quê.
- **Menos respostas forçadas:** o modelo só é obrigado a escolher uma palavra (o tipo do pedido, sim ou não) e um comando que exista na tela. Conversa, planos, buscas e respostas são escritos livremente.
- **Pergunta quando está em dúvida:** "É Conta Corrente ou Conta Poupança?". A dúvida é medida nas probabilidades do modelo, não na opinião dele.
- **Aprende:** quando uma tarefa vai direto até o fim, o caminho fica guardado e na próxima vez é repetido sem pensar, mesmo com outra palavra no lugar da que foi digitada. Se falhar, ou se você repetir o mesmo pedido em menos de um minuto, ele esquece.
- **Conhece você:** em **Sobre você** ficam coisas como `música: Spotify` ou `moro em Campinas`. Ele completa sozinho quando você conta.
- **Confere:** em tarefas de várias etapas, pergunta a si mesmo se o pedido foi cumprido, faz o que faltou uma vez e avisa quando não tem certeza.
- **Modo offline:** o Jarvis não usa a internet para nada. Em vez de pesquisar, responde "De memória" com o que o modelo poderoso sabe, e isso pode estar errado ou velho. Os outros aplicativos continuam com a internet deles.

Tudo fica em **Configurações → Pensar e lembrar** e **Modo offline, velocidade e tarefas**.

## Novidades da v6: especialistas e pesquisa

Em vez de um manual grande para tudo, o modelo recebe um manual curto conforme o momento e escreve o mínimo.

| Quem | O que faz | Exemplo do que escreve |
|---|---|---|
| Decide | escolhe entre conversar, pesquisar, calcular ou usar o celular | `pesquisar`, depois `peso tilápia bebê` |
| Dedo | faz uma etapa na tela | `digitar 2: arroz; enter; fim` |
| Voz | transforma o que foi achado em uma frase | `Pesa cerca de 1 grama.` |
| Código | busca, filtra, calcula, executa e confere | |

- **Pesquisa na internet:** o código busca no You.com (sem chave, com limite diário) ou na Wikipédia, separa as linhas que importam e, se precisar, abre até dois resultados. Nenhum app é aberto. O modo offline desliga.
- **Números conferidos:** se a resposta tiver um número que não estava no que foi achado, ela não é falada.
- **Diz por que parou:** em vez de uma frase genérica, fala a etapa, o motivo e o último resultado.
- **Você vê o que ele faz:** a island mostra "Carregando o modelo" ou "Pensando há 12 s", e as configurações guardam **O que ele pensou e fez** no último pedido.

## v7.1: sem contatos

O Jarvis não lê mais os contatos, não liga e não tem tarefa pronta de mensagem; as duas permissões saíram do app. Se uma tarefa pronta for escolhida e o pedido não disser o que ela precisa, ele a descarta em vez de perguntar.

## Compilar sem PC

1. Neste repositório, abra **Actions** → **Build PocketPal Assistant APK** → **Run workflow**.
2. Espere terminar (a v1 levou cerca de 1 hora) e baixe o artefato `pocketpal-jarvis-v7.1`.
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

Exemplos: "acessa o Firefox", "pesquisa lofi no YouTube", "quanto pesa uma tilápia bebê?", "me acorda às 7 e meia", "coloca um timer de 5 minutos", "clica em Entrar", "quem escreveu Dom Casmurro?".

Antes de enviar, publicar, apagar ou confirmar ele pergunta, e só segue com um "sim" falado ou tocado. Pagamentos, compras e senhas ficam sempre com você. Detalhes em [docs/SAFETY_AND_LIMITS.md](docs/SAFETY_AND_LIMITS.md).

## Limites

- Tarefas com vários passos dependem do modelo. Um modelo pequeno é mais rápido e vai bem nas tarefas prontas, mas erra mais no resto.
- Dois modelos ocupam mais memória. O poderoso só carrega se houver espaço livre para os dois.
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
