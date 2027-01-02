# OAIJP (Offline AI Jarvis Program): assistente de voz local para Android

Toque no botão flutuante, fale, e ele entende, mexe no celular e responde. Tudo com modelos que rodam no próprio celular. Este repositório é um pacote aplicado sobre o [PocketPal AI](https://github.com/a-ghorbani/pocketpal-ai), de código aberto.

## v10: OAIJP, início guiado e inglês

- **Nome novo: OAIJP.** O nome aparece no ícone, nas telas e nas mensagens. Textos sobre doações, Plus e relatórios de erro continuam dizendo PocketPal, porque vão para o projeto PocketPal.
- **Sem Pals.** Saíram do menu, do chat e da lista de telas. O assistente é o único.
- **Início guiado** no lugar do início dos Pals, em 5 passos:
  1. boas-vindas, o que o app faz, link do código e escolha do idioma;
  2. IA recomendada: **LFM2.5-350M heretic** (Q8_0, 362 MB) e, destacado em amarelo, **Qwen3.5-4B Uncensored HauhauCS** (Q4_K_M, 2,5 GB), com "pesado na memória RAM", a memória do celular e se é suficiente; e o reconhecimento de voz (Whisper Small);
  3. **Wikipédia sem imagens** na língua escolhida (português por padrão): todas as 319 línguas da Kiwix, com o tamanho de cada uma, o espaço livre e se cabe; download pelo próprio Android (continua com a tela apagada, opção "só no Wi-Fi"); ou mover um `.zim` que você já tem;
  4. **permissões com o motivo de cada uma e o que ela não faz** (microfone, aparecer sobre apps, acessibilidade, bateria, notificações);
  5. ligar a bolinha.
- **Configurações em duas abas.** **Simples**: status, idioma, IA e internet, voz, Wikipédia. **Avançado**: ouvir, pensar e lembrar, velocidade e atalhos, **Sobre** (baseado no PocketPal, com os links) e as opções do chat e do modelo. Descrições revistas; a escolha de idioma e o modo offline aparecem uma vez só.
- **Inglês.** Um botão troca tudo: telas, o que ele fala, o que ele entende (Whisper e comandos rápidos), a Wikipédia online, a ilha e a notificação.
- **Visual com profundidade:** cartões com sombra e luz em cima, botão principal com brilho, bolinha com reflexo de esfera e brilho em volta, ilha com vidro iluminado.
- **Correções na Wikipédia:** a língua recém-baixada passa a ser a usada (antes ganhava o maior arquivo); baixar de novo o mesmo arquivo substitui o antigo em vez de deixar uma cópia parada; um download que termina com o app fechado é aproveitado na próxima pergunta.

## v9.4: a Wikipédia na pasta do Jarvis

- O leitor da Kiwix abre o arquivo de novo pelo caminho, e o Android (armazenamento com escopo, desde o Android 11) só deixa um app abrir assim o que está nas pastas dele. Por isso a Wikipédia agora fica na pasta **`Android/media/com.pocketpalai.jarvis`**: mova o `.zim` para lá com um gerenciador de arquivos (como o ZArchiver) e toque em **Procurar na pasta do Jarvis**. Qualquer `.zim` ali é achado sozinho (o maior, se houver mais de um).
- Se você escolher um arquivo fora da pasta e o Android recusar, o Jarvis diz para onde mover.

## v9.3: Wikipédia no celular e raciocínio à vista

- **Wikipédia em português, sem internet.** Em Configurações › Jarvis › **Wikipédia no celular**, use um arquivo `.zim` da Kiwix (desde a v9.4, dentro da pasta do app) (recomendado: `wikipedia_pt_all_nopic`, todo o texto sem imagens). O modelo ganha duas ferramentas: procurar (busca no texto inteiro e nos títulos ao mesmo tempo, e entrega a abertura e as frases que respondem dos melhores artigos) e ler um artigo (a parte que fala do assunto). Funciona também com o celular bloqueado. Isso se chama *RAG* (geração com recuperação): o modelo não precisa saber tudo, só procurar bem.
- **Raciocínio na ilha.** Toque em "ver raciocínio" embaixo da ilha para ler o que o modelo pensou, cada ferramenta que usou e um pedaço do que recebeu. Com o painel aberto, a ilha fica na tela até você fechar no ✕.
- **Nunca fala as ferramentas.** Se o modelo escrever uma chamada como texto ou código (em vários formatos), ela é feita e não é falada. Nomes de ferramentas e números de itens da tela também não são falados.
- **A voz acompanha o trabalho.** Uma frase dita durante o trabalho que ainda esperava a vez quando chegou outra mais nova é pulada; a resposta final sempre é dita.
- **Qualquer modelo.** Nada foi preso a um modelo: escolha em **Pensar e lembrar** ou use o mesmo do chat. Modelos sem formato próprio de ferramentas usam o formato genérico.
- **Licença:** o leitor de `.zim` é a biblioteca `libkiwix` (GPLv3). Um APK compilado com ela fica sob a GPL; para uso pessoal, nada muda.

## v9.2: tela de bloqueio e contexto

- **Bolinha na tela de bloqueio.** Precisa da Acessibilidade do Jarvis ligada. Com o celular bloqueado ele só responde, pesquisa e faz contas; não mexe em nada, e não usa suas notas nem as conversas de antes. Ao desbloquear, volta ao normal na hora: o bloqueio é perguntado ao Android antes de cada passo, nunca guardado.
- **Só ouve depois do toque.** Não há palavra de ativação.
- **Cabe no contexto padrão de 2048:** ferramentas com descrições curtas e espaço da resposta que se ajusta. Para tarefas longas, use 8192. Se não couber, ele fala o que mudar.

## v9: um modelo, livre

O Jarvis agora funciona como o chat normal do PocketPal: o mesmo modelo, com as mesmas configurações, decide tudo sozinho.

- **Sem divisão de tarefas e sem regras fixas.** Nada de "se tiver a palavra X, faça Y". O modelo recebe o pedido e um conjunto de ferramentas (olhar a tela, tocar, escrever, rolar, voltar, abrir app, abrir link, ajustar o celular, pesquisar, ler página, perguntar a você, anotar, lembrar, calcular e atalhos) e usa quais quiser, na ordem que quiser, quantas vezes quiser. Isso se chama *chamada de ferramentas* (tool calling), e o jeito de trabalhar em volta é um *agente em laço* (agent loop, ou ReAct).
- **Fala quantas vezes quiser.** Tudo o que o modelo escreve fora das ferramentas é falado, em ordem, sem parar o trabalho. Ele termina quando responde sem pedir nenhuma ferramenta.
- **Um modelo só.** O modelo poderoso saiu. Quem escolhe o modelo é o cartão **Pensar e lembrar** (ou o mesmo do chat).
- **Pensa como no chat.** Usa a temperatura e o resto das configurações do chat. Em modelos que sabem pensar (como Qwen3), ele pensa antes de agir; dá para desligar em **Pensar antes de agir**.
- **Sem limite de tempo nem de passos.** Se ficar muitas tentativas numa mesma parte sem avançar, o sistema avisa o modelo: "pule esta parte e tente de outro jeito". Quem para é ele, ou você.
- **Seja direto:** as instruções pedem para agir sem rodeios e falar pouco.
- **Caminhos aprendidos viram dica**, não repetição automática. **Tarefas prontas viraram atalhos** que o modelo pode usar se quiser.
- **Comandos fixos:** só "para" e "nova conversa" continuam sem passar pelo modelo.
- **Visual preto e branco:** bolinha preta com anel branco fino (o estado aparece no movimento, não na cor), ilha preta com borda fina e botões de contorno, e cartões de configuração pretos.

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
2. Espere terminar (a v1 levou cerca de 1 hora) e baixe o artefato `pocketpal-jarvis-v10`.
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

- Tarefas com vários passos dependem do modelo. Um modelo pequeno é mais rápido, mas erra mais.
- Pensar antes de agir deixa o modelo mais esperto, mas demora mais para começar a falar. Com modelos sem ferramentas no formato do chat (template sem tool calling), ele tenta entender chamadas escritas no texto, mas pode errar mais.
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
