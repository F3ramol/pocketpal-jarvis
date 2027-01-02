import React, {useEffect, useState} from 'react';
import {Linking, ScrollView, StyleSheet, View} from 'react-native';

import {observer} from 'mobx-react';
import DeviceInfo from 'react-native-device-info';
import LinearGradient from 'react-native-linear-gradient';
import {Button, Text, ThemeProvider} from 'react-native-paper';
import {SafeAreaView} from 'react-native-safe-area-context';

import {ASR_TIERS} from '../../services/asr';
import {asrStore, modelStore, uiStore} from '../../store';
import {entryId} from '../../store/onboarding/onboardingPals';
import {APP_FULL_NAME, APP_NAME, lang, REPO_URL, tr} from '../core/lang';
import {jarvisSettings} from '../settings/jarvisSettings';
import {switchLanguage} from '../settings/language';
import {StepRow} from '../settings/SetupPanel';
import {
  GlowButton,
  Hint,
  mono,
  monoTheme,
  Surface3D,
  Tabs,
  styles as ui,
} from '../settings/ui';
import {useSetupSteps} from '../settings/useSetupSteps';

import {gigabytes} from './catalog';
import {fits, ramInGB, RECOMMENDED, type Recommended} from './models';
import {Verdict, WikiDownloader} from './WikiDownloader';

const STEPS = ['welcome', 'models', 'wiki', 'permissions', 'done'] as const;
type StepName = (typeof STEPS)[number];

const locale = () => (lang() === 'en' ? 'en-US' : 'pt-BR');

/** Finishes the first start; the app opens on the chat. */
export const finishSetup = () => {
  jarvisSettings.markSetupDone();
  uiStore.completeOnboarding({topic: null, modelId: null});
};

/** What the phone has, read once. */
const usePhone = () => {
  const [ramGB, setRamGB] = useState<number | null>(null);
  const [freeBytes, setFreeBytes] = useState<number | null>(null);
  useEffect(() => {
    Promise.resolve(DeviceInfo.getTotalMemory())
      .then(bytes => setRamGB(bytes > 0 ? ramInGB(bytes) : null))
      .catch(() => setRamGB(null));
    Promise.resolve(DeviceInfo.getFreeDiskStorage())
      .then(bytes => setFreeBytes(bytes > 0 ? bytes : null))
      .catch(() => setFreeBytes(null));
  }, []);
  return {ramGB, freeBytes};
};

const Title = ({children}: {children: string}) => (
  <Text variant="headlineSmall" style={styles.title}>
    {children}
  </Text>
);

// --- Welcome -----------------------------------------------------------

const Welcome = observer(() => (
  <>
    <View style={styles.hero}>
      <LinearGradient
        colors={['#FFFFFF', '#9E9E9E', '#2B2B2B']}
        start={{x: 0.3, y: 0.2}}
        end={{x: 0.8, y: 1}}
        style={styles.orb}
      />
      <Text variant="displaySmall" style={styles.brand}>
        {APP_NAME}
      </Text>
      <Hint>{APP_FULL_NAME}</Hint>
    </View>
    <Surface3D>
      <View style={styles.pad}>
        <Text variant="titleMedium">
          {tr(
            'Um assistente de voz no seu celular',
            'A voice assistant on your phone',
          )}
        </Text>
        <Hint>
          {tr(
            'Toque na bolinha, fale, e ele responde, pesquisa e mexe no celular por você. A IA roda dentro do celular: suas conversas não vão para nenhum servidor.',
            'Tap the bubble, talk, and it answers, searches and uses the phone for you. The AI runs inside the phone: your conversations go to no server.',
          )}
        </Hint>
        <Hint>
          {tr(
            'O código é aberto: qualquer pessoa pode conferir o que ele faz.',
            'The code is open: anyone can check what it does.',
          )}
        </Hint>
        <Button
          compact
          mode="text"
          icon="github"
          style={ui.start}
          onPress={() => Linking.openURL(REPO_URL)}>
          {tr('Ver o código no GitHub', 'See the code on GitHub')}
        </Button>
      </View>
    </Surface3D>
    <Surface3D>
      <View style={styles.pad}>
        <Text variant="titleMedium">{tr('Idioma', 'Language')}</Text>
        <Tabs
          options={[
            {id: 'pt', label: 'Português'},
            {id: 'en', label: 'English'},
          ]}
          value={jarvisSettings.language}
          onChange={value => {
            switchLanguage(value);
            jarvisSettings.setWikiLanguage(value);
          }}
        />
        <Hint>
          {tr(
            'Vale para as telas, para o que ele fala e para o que ele entende. Dá para trocar depois em Configurações.',
            'It applies to the screens, to what it says and to what it understands. You can change it later in Settings.',
          )}
        </Hint>
      </View>
    </Surface3D>
  </>
));

// --- Models ------------------------------------------------------------

const ModelCard = observer(
  ({item, ramGB}: {item: Recommended; ramGB: number | null}) => {
    const id = entryId(item.entry);
    const model = modelStore.models.find(m => m.id === id);
    const job = modelStore.activeDownloads.find(d => d.modelId === id);
    const ok = fits(item, ramGB);
    const megabytes = Math.round(item.entry.sizeBytes / 1024 ** 2);
    const size =
      megabytes >= 1024
        ? gigabytes(item.entry.sizeBytes, locale())
        : `${megabytes} MB`;
    const inUse = !!model && jarvisSettings.modelId === model.id;
    const download = async () => {
      const added = await modelStore.registerOnboardingPalModel(item.entry);
      if (!added) {
        return;
      }
      jarvisSettings.setModelId(added.id);
      modelStore.checkSpaceAndDownload(added.id).catch(() => {
        // The download error is shown by the app's own dialog.
      });
    };
    return (
      <Surface3D style={item.heavy ? styles.heavy : undefined}>
        <View style={styles.pad}>
          {item.heavy ? (
            <Text variant="labelLarge" style={styles.warn}>
              {tr(
                '⚠ Pesado na memória RAM: use apenas se o celular tiver muita memória',
                '⚠ Heavy on RAM: use only if the phone has plenty of memory',
              )}
            </Text>
          ) : (
            <Text variant="labelLarge" style={styles.good}>
              {tr('★ Recomendado', '★ Recommended')}
            </Text>
          )}
          <Text variant="titleMedium">{item.entry.displayName}</Text>
          <Hint>{lang() === 'en' ? item.about.en : item.about.pt}</Hint>
          <View style={ui.row}>
            <Hint>
              {tr('Memória do seu celular: ', 'Your phone’s memory: ')}
              {ramGB === null ? '?' : `${ramGB} GB`}
              {' · '}
              {tr('precisa de ', 'needs ')}
              {item.minRamGB} GB
            </Hint>
          </View>
          <Verdict
            ok={ok}
            text={
              ok === null
                ? tr('Não consegui ler a memória', 'Could not read the memory')
                : ok
                  ? tr('Suficiente', 'Enough')
                  : tr('Insuficiente', 'Not enough')
            }
          />
          {model?.isDownloaded ? (
            <Button
              mode={inUse ? 'text' : 'outlined'}
              style={ui.start}
              onPress={() => jarvisSettings.setModelId(model.id)}>
              {inUse
                ? tr('✓ Baixado e em uso', '✓ Downloaded and in use')
                : tr('Baixado · usar este', 'Downloaded · use this one')}
            </Button>
          ) : job ? (
            <View style={ui.row}>
              <Text variant="bodyMedium">
                {tr('Baixando ', 'Downloading ')}
                {Math.round(job.progress)}%
              </Text>
              <Button
                compact
                mode="text"
                onPress={() => modelStore.cancelDownload(id)}>
                {tr('Cancelar', 'Cancel')}
              </Button>
            </View>
          ) : (
            <Button mode="outlined" style={ui.start} onPress={download}>
              {tr(`Baixar (${size})`, `Download (${size})`)}
            </Button>
          )}
        </View>
      </Surface3D>
    );
  },
);

const Hearing = observer(() => {
  const state = asrStore.downloadStates.small;
  const megabytes = Math.round(ASR_TIERS.small.estimatedBytes / 1024 ** 2);
  return (
    <Surface3D>
      <View style={styles.pad}>
        <Text variant="titleMedium">
          {tr('Ouvir: reconhecimento de voz', 'Hearing: speech recognition')}
        </Text>
        <Hint>
          {tr(
            'Transforma sua fala em texto dentro do celular (Whisper Small).',
            'Turns your speech into text inside the phone (Whisper Small).',
          )}
        </Hint>
        {asrStore.isSelectedTierReady ? (
          <Verdict ok text={tr('✓ Pronto', '✓ Ready')} />
        ) : state === 'downloading' ? (
          <Text variant="bodyMedium">
            {tr('Baixando ', 'Downloading ')}
            {Math.round(asrStore.downloadProgress.small * 100)}%
          </Text>
        ) : (
          <Button
            mode="outlined"
            style={ui.start}
            onPress={() => asrStore.downloadModel('small')}>
            {tr(`Baixar (${megabytes} MB)`, `Download (${megabytes} MB)`)}
          </Button>
        )}
      </View>
    </Surface3D>
  );
});

const Models = observer(({ramGB}: {ramGB: number | null}) => (
  <>
    <Title>{tr('Escolha a IA', 'Pick the AI')}</Title>
    <Hint>
      {tr(
        'Ela roda inteira no celular. Estas foram testadas com o assistente; qualquer outra da tela Modelos também funciona.',
        'It runs entirely on the phone. These were tested with the assistant; any other from the Models screen works too.',
      )}
    </Hint>
    {RECOMMENDED.map(item => (
      <ModelCard key={entryId(item.entry)} item={item} ramGB={ramGB} />
    ))}
    <Hearing />
  </>
));

// --- Permissions and the end ---------------------------------------------

const Permissions = observer(({onModels}: {onModels: () => void}) => {
  const {steps} = useSetupSteps({onModels});
  return (
    <>
      <Title>{tr('Permissões', 'Permissions')}</Title>
      <Hint>
        {tr(
          'Cada uma com o motivo. Nenhuma envia nada seu para a internet, e dá para tirar qualquer uma depois nas configurações do Android.',
          'Each with its reason. None sends anything of yours to the internet, and you can remove any of them later in Android’s settings.',
        )}
      </Hint>
      {steps
        .filter(step => step.key !== 'model' && step.key !== 'asr')
        .map(step => (
          <Surface3D key={step.key}>
            <View style={styles.pad}>
              <StepRow step={step} showWhy />
            </View>
          </Surface3D>
        ))}
    </>
  );
});

const Done = observer(({onModels}: {onModels: () => void}) => {
  const {needed, running, toggleBubble, message, status} = useSetupSteps({
    onModels,
  });
  return (
    <>
      <Title>{tr('Tudo pronto', 'All set')}</Title>
      <Surface3D>
        <View style={styles.pad}>
          <Hint>
            {needed.length === 0
              ? tr(
                  'Ligue a bolinha, toque nela e fale. Ela fica por cima dos outros apps.',
                  'Turn the bubble on, tap it and talk. It stays on top of other apps.',
                )
              : tr(
                  `Ainda falta: ${needed.map(s => s.title).join(', ')}. Dá para terminar depois em Configurações.`,
                  `Still missing: ${needed.map(s => s.title).join(', ')}. You can finish later in Settings.`,
                )}
          </Hint>
          {running ? (
            <Verdict ok text={tr('✓ Bolinha ligada', '✓ Bubble on')} />
          ) : (
            <GlowButton
              label={tr('Ligar a bolinha', 'Turn the bubble on')}
              disabled={!status || needed.length > 0}
              onPress={toggleBubble}
            />
          )}
          {message}
        </View>
      </Surface3D>
    </>
  );
});

// --- The guide ----------------------------------------------------------

/** The first start: language, AI, Wikipedia and permissions, with reasons. */
export const SetupGuide = observer(() => {
  const [index, setIndex] = useState(0);
  const phone = usePhone();
  const step: StepName = STEPS[index];
  const last = index === STEPS.length - 1;
  // Models live on the Models screen, reachable once the guide ends.
  const toModels = () => setIndex(STEPS.indexOf('models'));

  return (
    <ThemeProvider theme={monoTheme}>
      <SafeAreaView style={styles.screen}>
        <View style={styles.top}>
          <View style={styles.dots}>
            {STEPS.map((name, i) => (
              <View
                key={name}
                style={[styles.dot, i <= index && styles.dotOn]}
              />
            ))}
          </View>
          {last ? null : (
            <Button compact mode="text" onPress={finishSetup}>
              {tr('Pular', 'Skip')}
            </Button>
          )}
        </View>
        <ScrollView contentContainerStyle={styles.body}>
          {step === 'welcome' ? <Welcome /> : null}
          {step === 'models' ? <Models ramGB={phone.ramGB} /> : null}
          {step === 'wiki' ? (
            <>
              <Title>
                {tr('Wikipédia sem internet', 'Wikipedia without internet')}
              </Title>
              <WikiDownloader freeBytes={phone.freeBytes} />
            </>
          ) : null}
          {step === 'permissions' ? <Permissions onModels={toModels} /> : null}
          {step === 'done' ? <Done onModels={toModels} /> : null}
        </ScrollView>
        <View style={styles.bottom}>
          {index > 0 ? (
            <Button mode="text" onPress={() => setIndex(index - 1)}>
              {tr('Voltar', 'Back')}
            </Button>
          ) : (
            <View />
          )}
          <View style={styles.next}>
            <GlowButton
              label={
                last
                  ? tr('Começar', 'Start')
                  : step === 'wiki'
                    ? tr('Continuar (ou pular)', 'Continue (or skip)')
                    : tr('Continuar', 'Continue')
              }
              onPress={last ? finishSetup : () => setIndex(index + 1)}
            />
          </View>
        </View>
      </SafeAreaView>
    </ThemeProvider>
  );
});

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: '#000000'},
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  dots: {flexDirection: 'row', gap: 6},
  dot: {width: 22, height: 4, borderRadius: 2, backgroundColor: '#2A2A2A'},
  dotOn: {backgroundColor: '#FFFFFF'},
  body: {padding: 16, gap: 10, paddingBottom: 32},
  bottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#1F1F1F',
  },
  next: {minWidth: 180},
  pad: {padding: 18, gap: 10},
  title: {color: mono.text, marginTop: 8},
  hero: {alignItems: 'center', paddingVertical: 24, gap: 6},
  orb: {
    width: 96,
    height: 96,
    borderRadius: 48,
    marginBottom: 12,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.85)',
  },
  brand: {color: mono.text, fontWeight: '800', letterSpacing: 4},
  heavy: {borderWidth: 1, borderColor: '#FFC857', borderRadius: 22},
  warn: {color: '#FFC857'},
  good: {color: mono.good},
});
