import React, {useCallback, useEffect, useState} from 'react';

import {Button} from 'react-native-paper';
import DeviceInfo from 'react-native-device-info';

import {lang, tr} from '../core/lang';
import {AssistantBridge, type WikiStatus} from '../native/AssistantBridge';
import {FOLDER, WikiDownloader} from '../setup/WikiDownloader';

import {Block, Hint, More, Panel, styles, useTask} from './ui';

const thousands = (n: number) =>
  n.toLocaleString(lang() === 'en' ? 'en-US' : 'pt-BR');

const describe = (status: WikiStatus | null): string => {
  if (status?.ready) {
    return tr(
      `${status.name}: ${thousands(status.articles)} artigos${
        status.fullText ? '' : ', busca só por título'
      }`,
      `${status.name}: ${thousands(status.articles)} articles${
        status.fullText ? '' : ', title search only'
      }`,
    );
  }
  return status?.problem ?? tr('Nenhuma ainda', 'None yet');
};

const outcome = (status: WikiStatus): string => {
  if (!status.ready) {
    throw new Error(
      status.problem ??
        tr(
          `Nenhum .zim na pasta ${status.folder ?? FOLDER}. Mova o arquivo para lá e tente de novo.`,
          `No .zim in the ${status.folder ?? FOLDER} folder. Move the file there and try again.`,
        ),
    );
  }
  return status.fullText
    ? tr(
        'Pronto. O assistente já pode pesquisar nela.',
        'Done. The assistant can search it now.',
      )
    : tr(
        'Abriu, mas este arquivo não tem o índice de busca: só vai achar artigos pelo título. Prefira um arquivo da Kiwix com “_all_”.',
        'It opened, but this file has no search index: it will only find articles by title. Prefer a Kiwix file with “_all_”.',
      );
};

/** A whole Wikipedia on the phone, to look things up without internet. */
export const WikiPanel = () => {
  const [status, setStatus] = useState<WikiStatus | null>(null);
  const [freeBytes, setFreeBytes] = useState<number | null>(null);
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
    Promise.resolve(DeviceInfo.getFreeDiskStorage())
      .then(bytes => setFreeBytes(bytes > 0 ? bytes : null))
      .catch(() => setFreeBytes(null));
  }, [refresh]);
  return (
    <Panel
      title={tr('Wikipédia no celular', 'Wikipedia on the phone')}
      summary={describe(status)}
      collapsible>
      <Block title={tr('Em uso', 'In use')} hint={describe(status)}>
        <Button
          mode="outlined"
          style={styles.start}
          onPress={look.run(async () =>
            outcome(await AssistantBridge.wikiUseFolder()),
          )}>
          {tr('Procurar o arquivo de novo', 'Look for the file again')}
        </Button>
        <Button
          compact
          mode="text"
          style={styles.start}
          onPress={look.run(async () => {
            const chosen = await AssistantBridge.wikiChoose();
            return chosen ? outcome(chosen) : undefined;
          })}>
          {tr('Escolher outro arquivo', 'Choose another file')}
        </Button>
        {look.message}
        {status?.ready ? (
          <Button
            compact
            mode="text"
            style={styles.start}
            onPress={forget.run(async () => {
              await AssistantBridge.wikiForget();
              return tr(
                'Parou de usar a Wikipédia. O arquivo continua no celular.',
                'Stopped using Wikipedia. The file stays on the phone.',
              );
            })}>
            {tr('Parar de usar', 'Stop using')}
          </Button>
        ) : null}
        {forget.message}
      </Block>
      <More title={tr('Baixar outra língua', 'Download another language')}>
        <WikiDownloader freeBytes={freeBytes} />
      </More>
      {status?.ready ? null : (
        <Hint>
          {tr(
            'Sem ela, no modo offline, ele responde só com o que o modelo sabe.',
            'Without it, in offline mode, it answers only from what the model knows.',
          )}
        </Hint>
      )}
    </Panel>
  );
};
