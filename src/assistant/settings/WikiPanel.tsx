import React, {useCallback, useEffect, useState} from 'react';

import {Button} from 'react-native-paper';

import {AssistantBridge, type WikiStatus} from '../native/AssistantBridge';

import {Block, Hint, Panel, styles, useTask} from './ui';

const thousands = (n: number) => n.toLocaleString('pt-BR');

const describe = (status: WikiStatus | null): string => {
  if (!status?.name) {
    return 'Nenhuma escolhida';
  }
  if (!status.ready) {
    return status.problem ?? 'Não abriu';
  }
  return `${status.name}: ${thousands(status.articles)} artigos${
    status.fullText ? '' : ', busca só por título'
  }`;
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
  const choose = useTask(refresh);
  const forget = useTask(refresh);
  useEffect(() => {
    refresh();
  }, [refresh]);
  return (
    <Panel title="Wikipédia no celular" summary={describe(status)} collapsible>
      <Hint>
        O Jarvis pesquisa nela sem internet, até com o celular bloqueado, e nada
        sai do celular. Baixe a Wikipédia em português pelo app Kiwix ou pelo
        site download.kiwix.org: o arquivo “wikipedia_pt_all_nopic” (sem
        imagens) tem todo o texto e é bem menor que o com imagens. Depois,
        escolha o arquivo .zim aqui.
      </Hint>
      <Block title="Arquivo" hint={describe(status)}>
        <Button
          mode="outlined"
          style={styles.start}
          onPress={choose.run(async () => {
            const chosen = await AssistantBridge.wikiChoose();
            if (!chosen) {
              return;
            }
            if (!chosen.ready) {
              throw new Error(chosen.problem ?? 'O arquivo não abriu.');
            }
            return chosen.fullText
              ? 'Pronto. O Jarvis já pode pesquisar nela.'
              : 'Abriu, mas este arquivo não tem o índice de busca: o Jarvis só vai achar artigos pelo título. Prefira um arquivo da Kiwix com “_all_”.';
          })}>
          {status?.name ? 'Trocar o arquivo' : 'Escolher o arquivo .zim'}
        </Button>
        {choose.message}
        {status?.name ? (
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
