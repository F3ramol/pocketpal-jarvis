import React from 'react';

import {useNavigation, type NavigationProp} from '@react-navigation/native';
import {observer} from 'mobx-react';
import {Button, TextInput} from 'react-native-paper';

import {modelStore} from '../../store';
import {ROUTES} from '../../utils/navigationConstants';
import {parseHabits} from '../core/habits';
import {tr} from '../core/lang';
import {startNewChat} from '../session/chat';

import {jarvisSettings} from './jarvisSettings';
import {Block, Hint, Panel, Picker, styles, Toggle, useTask} from './ui';

/** Picks whatever model the chat is using. */
const SAME = 'same';

const isUncompressed = (model?: {name: string; filename?: string}): boolean =>
  /[-_.](?:b?f16|f32)\b/i.test(`${model?.filename ?? ''} ${model?.name ?? ''}`);

/** Who thinks, and whether it may use the internet: the simple tab. */
export const ModelPanel = observer(() => {
  const navigation = useNavigation<NavigationProp<Record<string, undefined>>>();
  const models = modelStore.availableModels;
  const chosen = models.find(model => model.id === jarvisSettings.modelId);
  const used = chosen ?? modelStore.activeModel;
  const label = ({name, size}: (typeof models)[number]) =>
    size > 0 ? `${name} (${(size / 1e9).toFixed(1)} GB)` : name;
  const summary = [
    chosen?.name ?? tr('Mesmo modelo do chat', 'Same model as the chat'),
    jarvisSettings.offline
      ? tr('sem internet', 'offline')
      : tr('pode pesquisar na internet', 'may search the internet'),
  ].join(', ');

  return (
    <Panel
      title={tr('IA e internet', 'AI and internet')}
      summary={summary}
      collapsible>
      <Block
        title={tr('Modelo', 'Model')}
        hint={tr(
          'Um modelo só faz tudo: entende, mexe no celular, pesquisa e fala. Usa as mesmas configurações do chat.',
          'One model does everything: it understands, uses the phone, searches and talks. It uses the chat’s settings.',
        )}>
        {models.length === 0 ? (
          <Hint>
            {tr('Nenhum modelo baixado ainda.', 'No model downloaded yet.')}
          </Hint>
        ) : (
          <Picker
            title={tr('Modelo', 'Model')}
            options={[
              {id: SAME, label: tr('O mesmo do chat', 'The same as the chat')},
              ...models.map(model => ({id: model.id, label: label(model)})),
            ]}
            value={chosen?.id ?? SAME}
            onChange={id => jarvisSettings.setModelId(id === SAME ? null : id)}
          />
        )}
        {isUncompressed(used) ? (
          <Hint>
            {tr(
              'Este arquivo é a versão F16, a mais lenta no celular. A versão Q8_0 do mesmo modelo responde quase igual e é bem mais rápida.',
              'This file is the F16 version, the slowest on a phone. The Q8_0 version of the same model answers almost the same and is much faster.',
            )}
          </Hint>
        ) : null}
        <Button
          compact
          mode="text"
          style={styles.start}
          onPress={() => navigation.navigate(ROUTES.MODELS)}>
          {tr('Baixar outros modelos', 'Download other models')}
        </Button>
      </Block>
      <Toggle
        title={tr('Modo offline', 'Offline mode')}
        hint={tr(
          'Ligado, o assistente não usa a internet para nada: pesquisa só na Wikipédia do celular, se houver, ou responde com o que o modelo sabe (pode estar velho). Desligado, pode pesquisar na internet, e só as palavras da busca saem do celular.',
          'On, the assistant does not use the internet at all: it only searches the Wikipedia on the phone, if there is one, or answers from what the model knows (it may be outdated). Off, it may search the internet, and only the search words leave the phone.',
        )}
        value={jarvisSettings.offline}
        onChange={jarvisSettings.setOffline}
      />
    </Panel>
  );
});

/** What it remembers and how it thinks: the advanced tab. */
export const MemoryPanel = observer(() => {
  const {run, message} = useTask();
  const learned = useTask();
  const habits = parseHabits(jarvisSettings.habits).length;
  const notes = jarvisSettings.keptNotes
    .split('\n')
    .filter(line => line.trim()).length;
  const summary = [
    jarvisSettings.thinks
      ? tr('pensa antes de agir', 'thinks before acting')
      : tr('age direto', 'acts at once'),
    notes === 0
      ? tr('nenhuma nota', 'no notes')
      : tr(
          `${notes} ${notes === 1 ? 'nota' : 'notas'}`,
          `${notes} ${notes === 1 ? 'note' : 'notes'}`,
        ),
  ].join(', ');

  return (
    <Panel
      title={tr('Pensar e lembrar', 'Thinking and memory')}
      summary={summary}
      collapsible>
      <Toggle
        title={tr('Pensar antes de agir', 'Think before acting')}
        hint={tr(
          'Nos modelos que sabem pensar (como Qwen), ele pensa antes de cada passo. Fica mais esperto, mas demora mais para começar a falar.',
          'With models that can think (like Qwen), it thinks before each step. It gets smarter, but takes longer to start talking.',
        )}
        value={jarvisSettings.thinks}
        onChange={jarvisSettings.setThinks}
      />
      <Block
        title={tr('Sobre você', 'About you')}
        hint={tr(
          'Uma coisa por linha. Ele usa para saber do que você gosta ou qual app prefere, e completa sozinho quando você conta. Fica só no celular.',
          'One thing per line. It uses this to know what you like or which app you prefer, and adds to it when you tell it. It stays on the phone.',
        )}>
        <TextInput
          mode="outlined"
          multiline
          accessibilityLabel={tr('Sobre você', 'About you')}
          placeholder={tr(
            'música: Spotify\nmoro em Campinas',
            'music: Spotify\nI live in Boston',
          )}
          value={jarvisSettings.profile}
          onChangeText={jarvisSettings.setProfile}
        />
      </Block>
      <Block
        title={tr('Bloco de notas', 'Notepad')}
        hint={tr(
          'Uma nota por linha. Ele consulta em qualquer pedido. Também dá para dizer “anota que...”. Não guarde senhas.',
          'One note per line. It checks them on every request. You can also say “note that...”. Do not keep passwords here.',
        )}>
        <TextInput
          mode="outlined"
          multiline
          accessibilityLabel={tr('Bloco de notas', 'Notepad')}
          placeholder={tr('Minha vaga é a 12', 'My parking spot is 12')}
          value={jarvisSettings.keptNotes}
          onChangeText={jarvisSettings.setKeptNotes}
        />
      </Block>
      <Block
        title={tr('Caminhos aprendidos', 'Learned paths')}
        hint={
          habits === 0
            ? tr(
                'Quando uma tarefa dá certo de primeira, ele guarda o caminho e, num pedido parecido, recebe como dica.',
                'When a task works the first time, it keeps the path and gets it as a hint on a similar request.',
              )
            : tr(
                `${habits} ${habits === 1 ? 'caminho guardado' : 'caminhos guardados'} como dica. Se você repetir um pedido logo em seguida, ele esquece aquele caminho.`,
                `${habits} ${habits === 1 ? 'path' : 'paths'} kept as hints. If you repeat a request right after, it forgets that path.`,
              )
        }>
        {habits > 0 ? (
          <Button
            mode="outlined"
            onPress={learned.run(async () => {
              jarvisSettings.setHabits('');
              return tr('Esqueci todos.', 'All forgotten.');
            })}>
            {tr('Esquecer todos', 'Forget all')}
          </Button>
        ) : null}
        {learned.message}
      </Block>
      <Block
        title={tr('Conversa', 'Conversation')}
        hint={tr(
          'Fica na lista de chats como “Jarvis (voz)”. Ele lembra das últimas mensagens do dia.',
          'It stays in the chat list as “Jarvis (voz)”. It remembers the day’s last messages.',
        )}>
        <Button
          mode="outlined"
          disabled={!jarvisSettings.chatId}
          onPress={run(async () => {
            await startNewChat();
            return tr(
              'Pronto: a próxima fala começa uma conversa nova.',
              'Done: the next thing you say starts a new conversation.',
            );
          })}>
          {tr('Começar conversa nova', 'Start a new conversation')}
        </Button>
        {message}
      </Block>
    </Panel>
  );
});
