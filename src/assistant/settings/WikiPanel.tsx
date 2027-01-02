import React, {useCallback, useEffect, useState} from 'react';

import {Button} from 'react-native-paper';

import {AssistantBridge, type WikiStatus} from '../native/AssistantBridge';

import {Block, Hint, Panel, styles, useTask} from './ui';

const FOLDER = 'Android/media/com.pocketpalai.jarvis';

const thousands = (n: number) => n.toLocaleString('pt-BR');

const describe = (status: WikiStatus | null): string => {
  if (status?.ready) {
    return `${status.name}: ${thousands(status.articles)} artigos${
      status.fullText ? '' : ', busca só por título'
    }`;
  }
  return status?.problem ?? 'Nenhuma ainda';
};

const outcome = (status: WikiStatus): string => {
  if (!status.ready) {
    throw new Error(
      status.problem ??
        `Nenhum .zim na pasta ${status.folder ?? FOLDER}. Mova o arquivo para lá e tente de novo.`,
    );
  }
  return status.fullText
    ? 'Pronto. O Jarvis já pode pesquisar nela.'
    : 'Abriu, mas este arquivo não tem o índice de busca: o Jarvis só vai achar artigos pelo título. Prefira um arquivo da Kiwix com “_all_”.';
};

/** A whole Wikipedia on the phone, to look things up without internet. */
export const WikiPanel = () => {
  const [status, setStatus] = useState<WikiStatus | null>(null);
  const refresh = useCallback(
    () =>
      AssistantBridge.wikiStatus()
        .then(setStatus)
        .catch(() => setStatus(null)),
    [],
  );
  const look = useTask(refresh);
  const forget = useTask(refresh);
  useEffect(() => {
    refresh();
  }, [refresh]);
  const folder = status?.folder ?? FOLDER;
  return (
    <Panel title="Wikipédia no celular" summary={describe(status)} collapsible>
      <Hint>
        O Jarvis pesquisa nela sem internet, até com o celular bloqueado, e nada
        sai do celular. Baixe a Wikipédia em português da Kiwix (o arquivo
        “wikipedia_pt_all_nopic”, todo o texto sem imagens) e, com um
        gerenciador de arquivos como o ZArchiver, mova o .zim para a pasta{' '}
        {folder}. O Android só deixa o Jarvis abrir o arquivo nessa pasta. Mover
        dentro do celular é instantâneo.
      </Hint>
      <Block title="Arquivo" hint={describe(status)}>
        <Button
          mode="outlined"
          style={styles.start}
          onPress={look.run(async () =>
            outcome(await AssistantBridge.wikiUseFolder()),
          )}>
          Procurar na pasta do Jarvis
        </Button>
        <Button
          compact
          mode="text"
          style={styles.start}
          onPress={look.run(async () => {
            const chosen = await AssistantBridge.wikiChoose();
            return chosen ? outcome(chosen) : undefined;
          })}>
          Escolher outro arquivo
        </Button>
        {look.message}
        {status?.ready ? (
          <Button
            compact
            mode="text"
            style={styles.start}
            onPress={forget.run(async () => {
              await AssistantBridge.wikiForget();
              return 'O Jarvis parou de usar a Wikipédia. O arquivo continua no celular.';
            })}>
            Parar de usar
          </Button>
        ) : null}
        {forget.message}
      </Block>
    </Panel>
  );
};
