import React, {useCallback, useEffect, useState} from 'react';
import {StyleSheet, View} from 'react-native';

import {observer} from 'mobx-react';
import {Button, Switch, Text} from 'react-native-paper';

import {lang, tr} from '../core/lang';
import {AssistantBridge, type WikiDownload} from '../native/AssistantBridge';
import {jarvisSettings} from '../settings/jarvisSettings';
import {Hint, mono, Surface3D, styles as ui} from '../settings/ui';

import {
  gigabytes,
  languageName,
  loadEditions,
  sortEditions,
  type WikiEdition,
} from './catalog';

/** Where a .zim that came from elsewhere goes. */
export const FOLDER = 'Android/media/com.pocketpalai.jarvis';

const locale = () => (lang() === 'en' ? 'en-US' : 'pt-BR');

/** A word that stands out: green when fine, red when not. */
export const Verdict = ({ok, text}: {ok: boolean | null; text: string}) => (
  <Text
    variant="labelLarge"
    style={{
      color: ok === null ? mono.soft : ok ? mono.good : mono.bad,
    }}>
    {text}
  </Text>
);

const REASONS: Record<number, {pt: string; en: string}> = {
  1: {pt: 'Tentando de novo em breve.', en: 'Trying again soon.'},
  2: {pt: 'Esperando a internet.', en: 'Waiting for the internet.'},
  3: {pt: 'Esperando o Wi-Fi.', en: 'Waiting for Wi-Fi.'},
  1006: {pt: 'Falta espaço no celular.', en: 'Not enough space on the phone.'},
  1007: {pt: 'O armazenamento sumiu.', en: 'The storage is gone.'},
  1009: {pt: 'O arquivo já existe.', en: 'The file already exists.'},
};

const reasonText = (reason: number): string => {
  const known = REASONS[reason];
  return known
    ? tr(known.pt, known.en)
    : tr(`Código do Android: ${reason}.`, `Android code: ${reason}.`);
};

/** Picks a language, shows what fits, and downloads it with Android. */
export const WikiDownloader = observer(
  ({freeBytes}: {freeBytes: number | null}) => {
    const [editions, setEditions] = useState<WikiEdition[]>([]);
    const [live, setLive] = useState(true);
    const [all, setAll] = useState(false);
    const [wifiOnly, setWifiOnly] = useState(true);
    const [download, setDownload] = useState<WikiDownload | null>(null);
    const [problem, setProblem] = useState<string | null>(null);

    useEffect(() => {
      loadEditions().then(found => {
        setEditions(found.editions);
        setLive(found.live);
      });
    }, []);

    const poll = useCallback(
      () =>
        AssistantBridge.wikiDownloadProgress()
          .then(setDownload)
          .catch(() => setDownload(null)),
      [],
    );
    useEffect(() => {
      poll();
      const timer = setInterval(poll, 1500);
      return () => clearInterval(timer);
    }, [poll]);

    const sorted = sortEditions(editions, jarvisSettings.wikiLanguage);
    const chosen =
      sorted.find(e => e.lang === jarvisSettings.wikiLanguage) ?? sorted[0];
    const shown = all ? sorted : sorted.slice(0, 8);
    const room = (e: WikiEdition) =>
      freeBytes === null ? null : freeBytes > e.bytes * 1.05;
    const going = download?.state === 'running' || download?.state === 'paused';

    const start = async () => {
      if (!chosen) {
        return;
      }
      setProblem(null);
      try {
        await AssistantBridge.wikiDownload(chosen.url, chosen.file, wifiOnly);
        await poll();
      } catch (error) {
        setProblem(error instanceof Error ? error.message : String(error));
      }
    };

    return (
      <>
        <Hint>
          {tr(
            'O assistente pesquisa nela para responder sobre fatos, mesmo sem internet. É todo o texto de todos os artigos, sem imagens nem sons. Opcional.',
            'The assistant searches it to answer about facts, even offline. It is all the text of every article, without pictures or sounds. Optional.',
          )}
        </Hint>
        <Surface3D>
          <View style={styles.pad}>
            <Hint>
              {tr('Espaço livre no celular: ', 'Free space on the phone: ')}
              {freeBytes === null ? '?' : gigabytes(freeBytes, locale())}
            </Hint>
            {live ? null : (
              <Hint>
                {tr(
                  'Sem internet agora: mostrando as versões conhecidas.',
                  'No internet now: showing the known versions.',
                )}
              </Hint>
            )}
            {shown.map(e => {
              const on = e.lang === chosen?.lang;
              const ok = room(e);
              return (
                <Button
                  key={e.lang}
                  mode={on ? 'contained' : 'outlined'}
                  style={styles.choice}
                  contentStyle={styles.choiceFace}
                  accessibilityState={{selected: on}}
                  onPress={() => jarvisSettings.setWikiLanguage(e.lang)}>
                  {`${languageName(e.lang)} · ${gigabytes(e.bytes, locale())}${
                    ok === false ? tr(' · não cabe', ' · does not fit') : ''
                  }`}
                </Button>
              );
            })}
            {sorted.length > 8 ? (
              <Button
                compact
                mode="text"
                style={ui.start}
                onPress={() => setAll(!all)}>
                {all
                  ? tr('Mostrar menos', 'Show fewer')
                  : tr(
                      `Todas as línguas (${sorted.length})`,
                      `All languages (${sorted.length})`,
                    )}
              </Button>
            ) : null}
          </View>
        </Surface3D>
        {chosen ? (
          <Surface3D>
            <View style={styles.pad}>
              <Text variant="titleMedium">
                {languageName(chosen.lang)} ·{' '}
                {gigabytes(chosen.bytes, locale())}
              </Text>
              <Verdict
                ok={room(chosen)}
                text={
                  room(chosen) === null
                    ? tr(
                        'Não consegui ler o espaço livre',
                        'Could not read the free space',
                      )
                    : room(chosen)
                      ? tr('Cabe no seu celular', 'Fits on your phone')
                      : tr(
                          'Não cabe: libere espaço antes',
                          'Does not fit: free some space first',
                        )
                }
              />
              <Hint>{chosen.file}</Hint>
              {download?.state === 'done' ? (
                <Verdict
                  ok
                  text={tr(
                    '✓ Baixada. O assistente já pode pesquisar nela.',
                    '✓ Downloaded. The assistant can search it now.',
                  )}
                />
              ) : going ? (
                <>
                  <Text variant="bodyMedium">
                    {tr('Baixando: ', 'Downloading: ')}
                    {download.total > 0
                      ? `${Math.floor((download.done / download.total) * 100)}% · ${gigabytes(download.done, locale())}`
                      : tr('começando…', 'starting…')}
                  </Text>
                  {download.state === 'paused' ? (
                    <Hint>{reasonText(download.reason)}</Hint>
                  ) : null}
                  <Hint>
                    {tr(
                      'Pode fechar o app: o Android continua o download e mostra o andamento na notificação.',
                      'You can close the app: Android keeps downloading and shows the progress in the notification.',
                    )}
                  </Hint>
                  <Button
                    compact
                    mode="text"
                    style={ui.start}
                    onPress={() =>
                      AssistantBridge.wikiDownloadCancel().then(poll)
                    }>
                    {tr('Cancelar o download', 'Cancel the download')}
                  </Button>
                </>
              ) : (
                <>
                  <View style={ui.row}>
                    <View style={ui.grow}>
                      <Text variant="titleSmall">
                        {tr('Só no Wi-Fi', 'Wi-Fi only')}
                      </Text>
                      <Hint>
                        {tr(
                          'Para não gastar seus dados móveis.',
                          'So it does not use your mobile data.',
                        )}
                      </Hint>
                    </View>
                    <Switch value={wifiOnly} onValueChange={setWifiOnly} />
                  </View>
                  {download?.state === 'failed' ? (
                    <Text style={{color: mono.bad}}>
                      {tr('O download falhou. ', 'The download failed. ')}
                      {reasonText(download.reason)}
                    </Text>
                  ) : null}
                  <Button
                    mode="outlined"
                    style={ui.start}
                    disabled={room(chosen) === false}
                    onPress={start}>
                    {tr('Baixar esta', 'Download this one')}
                  </Button>
                </>
              )}
              {problem ? (
                <Text style={{color: mono.bad}}>{problem}</Text>
              ) : null}
            </View>
          </Surface3D>
        ) : null}
        <Hint>
          {tr(
            `Já tem o arquivo .zim? Mova para a pasta ${FOLDER} com um gerenciador de arquivos (como o ZArchiver). O Android só deixa o app abrir o arquivo nessa pasta ou na dele.`,
            `Already have the .zim file? Move it to the ${FOLDER} folder with a file manager (like ZArchiver). Android only lets the app open the file in that folder or its own.`,
          )}
        </Hint>
      </>
    );
  },
);

const styles = StyleSheet.create({
  pad: {padding: 18, gap: 10},
  choice: {borderRadius: 14},
  choiceFace: {justifyContent: 'flex-start', minHeight: 44},
});
