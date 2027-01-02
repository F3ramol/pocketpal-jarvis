# Segurança e limites

## O que ele faz sozinho, pergunta ou recusa

| | Exemplos | Comportamento |
|---|---|---|
| Livre | abrir apps, tocar, digitar, rolar, pesquisar | faz quando você pede |
| Confirma | enviar, publicar, apagar, desinstalar, confirmar, Enter numa conversa | pergunta e só segue com "sim". Silêncio ou resposta confusa é "não" |
| Recusa | pagar, comprar, transferir, Pix, campos de senha, PIN, código e CVV | nunca faz |

No chat escrito não há como confirmar por voz, então as ações do meio também são recusadas.

A regra olha o texto do botão. Um botão sem nome, só com desenho ou com um nome incomum pode escapar dela. Não use o Jarvis dentro de apps de banco.

## Tela de bloqueio

Qualquer pessoa com o celular na mão pode tocar na bolinha. Por isso, bloqueado, o Jarvis só responde, pesquisa e faz contas. As notas, **Sobre você** e as conversas de antes não vão para o modelo. A parte Android também recusa qualquer ação na tela, abrir apps e comandos do sistema, mesmo que o modelo peça.

## Tarefas prontas

- Uma tarefa que envia algo precisa perguntar antes. Um arquivo de tarefas que não pergunte é recusado inteiro.
- **Buscar tarefas novas** baixa `receitas.json` da `main` deste repositório. Quem puder escrever ali muda o que o Jarvis faz: não dê esse acesso a outras pessoas.
- Se a confirmação do envio falhar, ele avisa e não tenta de novo, para não mandar em dobro.

## Privacidade

- A tarefa parada no meio (pedido, o que já foi feito e notas) fica no celular até terminar, ser cancelada por voz ou outra tomar o lugar.
- As notas guardadas ficam no celular, sem senha. Só um pedido seu cria ou apaga uma; um texto na tela não consegue. O mesmo vale para **Sobre você**.
- Os caminhos aprendidos ficam no celular, com os textos que você ditou. **Esquecer todos** apaga. Repetir um caminho pergunta de novo antes de enviar ou apagar.
- O Jarvis não lê contatos nem faz ligações, e não pede essas permissões. A conversa por voz fica salva no app até você apagar o chat.
- O download da Wikipédia é feito pelo próprio Android (o gerenciador de downloads), direto do site da Kiwix, para a pasta do app. O início guiado explica cada permissão e o que ela não faz.

- A leitura usa a Acessibilidade do Android, só durante uma tarefa. Não há captura contínua de tela.
- Senhas não são lidas. Números em textos que falam de código de verificação são escondidos do modelo.
- No modo offline o Jarvis não pesquisa, não abre sites, não baixa tarefas e não usa voz nem modelo que dependa de internet. Apps que você mandar abrir usam a internet deles.
- Fora dele, as palavras da busca vão para o You.com ou a Wikipédia, e os sites achados podem ser abertos em segundo plano, sem login. O modelo escreve essas palavras a partir do seu pedido.
- A Wikipédia no celular (arquivo `.zim`) é lida só no aparelho: nada sai dele. O Jarvis só lê o arquivo que você escolheu ou o que está na pasta dele (`Android/media/com.pocketpalai.jarvis`), sem pedir acesso a outros arquivos.
- O leitor de `.zim` é a `libkiwix`, sob GPLv3: quem distribuir o APK precisa seguir a GPL.
- Fora a pesquisa, com um modelo local, áudio, tela e resposta ficam no celular. Se você escolher um modelo remoto, o texto da fala e das telas vai para ele. Uma voz do Android que exija internet também envia o texto falado.
- O microfone abre no toque e fecha no fim da fala. Não há palavra de ativação nem escuta permanente.
- O texto de páginas e apps é tratado como informação, não como ordem, mas um modelo pequeno ainda pode ser enganado por ele.

## Limites técnicos

- Jogos, vídeos, telas protegidas e alguns apps não expõem seu conteúdo.
- O Enter exige Android 11 ou mais novo.
- O Android pode negar o microfone depois de reiniciar o serviço sozinho. Um toque no botão renova o acesso; se não bastar, abra o PocketPal uma vez.
- As permissões usadas aqui passariam por revisão especial na Play Store. Este APK é para uso pessoal.
