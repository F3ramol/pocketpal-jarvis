# PocketPal Jarvis: assistente de voz local para Android

Toque no botão flutuante, fale, e ele entende, mexe no celular e responde. Tudo com modelos que você baixa e escolhe no PocketPal. Este repositório é um pacote aplicado sobre o [PocketPal oficial](https://github.com/a-ghorbani/pocketpal-ai).

## v8.1: o pequeno escreve as frases

- **Divisão clara:** o poderoso responde com um número ou poucas palavras ("qual das duas Anas"). O rápido transforma isso na frase falada: perguntas, o que vai fazer, cada passo e o final. O código confere: frase que não fala do pedido não é dita. Com um modelo só, os passos são ditos pelo código para não parar o trabalho.
- **Pergunta com contexto:** toda pergunta diz do que se trata. Se o modelo não sabe dizer o que falta, ele não pergunta.
- **Perguntas comuns não viram toque na tela:** antes de escolher, o modelo vê exemplos parecidos com o pedido; na dúvida, decide se a tela é mesmo necessária.
- **Menos releitura com um modelo só:** a busca e a resposta continuam na mesma conversa.

## Novidades da v8: o ciclo

Não há mais lista de etapas. Ele repete quatro coisas até terminar: **olha** a tela, **escolhe** um número, **toca** e **compara** o que mudou.

- **O modelo poderoso escolhe, o rápido fala.** O poderoso entende o pedido e responde só com um número (ou uma palavra como `voltar`). O rápido conversa e diz a ideia enquanto o outro olha a tela. Com um modelo só, ele faz as duas coisas.
- **Lê pouco:** no mesmo lugar, o modelo recebe só o que apareceu, mudou ou sumiu. Cada item mantém seu número.
- **Fala enquanto trabalha:** "Vou abrir a loja e procurar o arroz", "Abrindo Loja", "Escrevendo arroz". O trabalho nunca espera a voz. Desliga em **Ouvir e falar**.
- **Vê melhor:** botões sem nome aparecem pela posição ("ícone em cima à direita"), o menu de baixo não é mais cortado e itens repetidos têm ordem.
- **Toca melhor:** se o toque não fizer nada, ele toca de novo como um dedo. Confere se o texto entrou no campo. Também segura e passa para o lado.
- **Não fica preso:** o que não funciona em uma tela sai das opções. Depois de sete passos sem nada novo, ele para e diz onde parou.
- **Confere o pedido:** antes de dizer "Pronto", compara com o pedido inteiro e volta se faltou uma parte.
- **Ouve melhor:** só pede para falar quando o microfone abriu, não corta quem para para pensar, não perde o começo de uma voz baixa e não troca palavras comuns por nomes de apps.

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

O modelo só entende o pedido e preenche uma ficha; o código executa e confere.

- **Tarefas prontas:** rota, vídeo, música e busca na Play Store. Ditas de forma clara, nem passam pelo modelo. Se faltar algo, ele pergunta ("Para onde?").
- **Parar e corrigir:** toque na bolinha no meio de uma tarefa e fale "não, o outro botão" ou "continua". Ele retoma de onde parou, por até 30 minutos, mesmo que o Android feche o app.
- **Ler página:** lê o texto de uma página inteira, rolando sozinho, e responde com um resumo.
- **Bloco de notas:** ele anota o que descobriu e relê a cada passo, em qualquer tarefa. Com "anota que..." a nota fica guardada; dá para ver e editar em **Configurações → Pensar e lembrar**.
- **Tarefas novas sem APK novo:** edite `src/assistant/recipes/receitas.json` na `main`, aumente `versao` e toque em **Buscar tarefas novas**.
- **Voz:** escolha a voz e arraste a velocidade em **Configurações → Ouvir e falar**.
- **Memória:** a conversa por voz fica no chat "Jarvis (voz)", e ele considera as últimas mensagens. Diga "nova conversa" para recomeçar.

## Novidades da v7: modo offline e aprendizado

- **Menos respostas forçadas:** o modelo só é obrigado a escolher uma palavra (o tipo do pedido, sim ou não) e um comando que exista na tela. Conversa, planos, buscas e respostas são escritos livremente.
- **Pergunta quando está em dúvida:** "É Conta Corrente ou Conta Poupança?". A dúvida é medida nas probabilidades do modelo, não na opinião dele.
- **Aprende:** quando uma tarefa vai direto até o fim, o caminho fica guardado e na próxima vez é repetido sem pensar, mesmo com outra palavra no lugar da que foi digitada. Se falhar, ou se você repetir o mesmo pedido em menos de um minuto, ele esquece.
- **Conhece você:** em **Sobre você** ficam coisas como `música: Spotify` ou `moro em Campinas`. Ele completa sozinho quando você conta.
- **Modo offline:** o Jarvis não usa a internet para nada. Em vez de pesquisar, responde "De memória" com o que o modelo poderoso sabe, e isso pode estar errado ou velho. Os outros aplicativos continuam com a internet deles.

Tudo fica em **Configurações → Pensar e lembrar** e **Modo offline, velocidade e tarefas**.

## Novidades da v6: especialistas e pesquisa

Em vez de um manual grande para tudo, o modelo recebe um manual curto conforme o momento e escreve o mínimo.

| Quem | O que faz | Exemplo do que escreve |
|---|---|---|
| Decide | escolhe entre conversar, pesquisar, calcular ou usar o celular | `pesquisar`, depois `peso tilápia bebê` |
| Dedo | escolhe um item da tela | `3` |
| Voz | transforma o que foi achado em uma frase | `Pesa cerca de 1 grama.` |
| Código | busca, filtra, calcula, executa e confere | |

- **Pesquisa na internet:** o código busca no You.com (sem chave, com limite diário) ou na Wikipédia, separa as linhas que importam e, se precisar, abre até dois resultados. Nenhum app é aberto. O modo offline desliga.
- **Números conferidos:** se a resposta tiver um número que não estava no que foi achado, ela não é falada.
- **Diz por que parou:** em vez de uma frase genérica, fala onde parou, o motivo e o último resultado.
- **Você vê o que ele faz:** a island mostra "Carregando o modelo" ou "Pensando há 12 s", e as configurações guardam **O que ele pensou e fez** no último pedido.

## v7.1: sem contatos

O Jarvis não lê mais os contatos, não liga e não tem tarefa pronta de mensagem; as duas permissões saíram do app. Se uma tarefa pronta for escolhida e o pedido não disser o que ela precisa, ele a descarta em vez de perguntar.

## Compilar sem PC

1. Neste repositório, abra **Actions** → **Build PocketPal Assistant APK** → **Run workflow**.
2. Espere terminar (a v1 levou cerca de 1 hora) e baixe o artefato `pocketpal-jarvis-v8.1`.
3. Instale o APK. Ele usa a mesma chave da v1, então deve atualizar por cima sem apagar os modelos.

O app se chama `com.pocketpalai.jarvis` e fica ao lado do PocketPal da Play Store. Um não enxerga os modelos nem as conversas do outro.

## Primeira configuração

1. Em **Modelos**, baixe ou importe (`+` → **Add Local Model**) um GGUF.
2. Em **Configurações → Ouvir e falar**, baixe o reconhecimento de voz (Whisper). O Small é o recomendado; o Base é mais rápido, mas erra bem mais em português.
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
- Dois modelos ocupam mais memória. O poderoso só carrega se houver espaço livre para os dois; sem ele, o rápido faz tudo.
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
