import React from 'react';

import {observer} from 'mobx-react';
import {Button, TextInput} from 'react-native-paper';

import {modelStore} from '../../store';
import {ModelOrigin} from '../../utils/types';
import {parseHabits} from '../core/habits';
import {parseJob, pausedJob} from '../core/job';
import {startNewChat} from '../session/chat';

import {jarvisSettings} from './jarvisSettings';
import {Block, Hint, Panel, Picker, Toggle, useTask} from './ui';

/** Picks whatever model PocketPal is using. */
const SAME = 'same';
/** No strong model: the fast one does everything. */
const NONE = 'none';

const UNCOMPRESSED =
  'Este arquivo é a versão F16, a mais lenta no celular. A versão Q8_0 do mesmo modelo responde quase igual e é bem mais rápida.';

const isUncompressed = (model?: {name: string; filename?: string}): boolean =>
  /[-_.](?:b?f16|f32)\b/i.test(`${model?.filename ?? ''} ${model?.name ?? ''}`);

/** Who thinks, and what it remembers. */
export const MemoryPanel = observer(() => {
  const {run, message} = useTask();
  const learned = useTask();
  const models = modelStore.availableModels;
  const chosen = models.find(model => model.id === jarvisSettings.modelId);
  const strong = models.filter(
    model =>
      model.origin !== ModelOrigin.REMOTE &&
      model.id !== jarvisSettings.modelId,
  );
  const powerful = strong.find(
    model => model.id === jarvisSettings.strongModelId,
  );
  const fast = chosen ?? modelStore.activeModel;
  const label = ({name, size}: (typeof models)[number]) =>
    size > 0 ? `${name} (${(size / 1e9).toFixed(1)} GB)` : name;
  const habits = parseHabits(jarvisSettings.habits).length;
  const notes = jarvisSettings.keptNotes
    .split('\n')
    .filter(line => line.trim()).length;
  const paused = pausedJob(parseJob(jarvisSettings.unfinishedJob));
  const summary = [
    chosen?.name ?? 'Mesmo modelo do chat',
    powerful ? `poderoso: ${powerful.name}` : 'sem modelo poderoso',
    notes === 0 ? 'nenhuma nota' : `${notes} ${notes === 1 ? 'nota' : 'notas'}`,
  ].join(', ');

  return (
    <Panel title="Pensar e lembrar" summary={summary} collapsible>
      <Block
        title="Modelo rápido"
        hint="É a voz: conversa e conta o que está fazendo. Sem um poderoso, ele também faz todo o resto. Quanto menor, mais rápido.">
        <Picker
          title="Modelo rápido"
          options={[
            {id: SAME, label: 'O mesmo do chat'},
            ...models.map(model => ({id: model.id, label: label(model)})),
          ]}
          value={chosen?.id ?? SAME}
          onChange={id => jarvisSettings.setModelId(id === SAME ? null : id)}
        />
        {isUncompressed(fast) ? <Hint>{UNCOMPRESSED}</Hint> : null}
      </Block>
      <Block
        title="Modelo poderoso"
        hint="É a cabeça: entende o pedido e escolhe cada toque na tela, respondendo só com um número. Fica na memória junto com o rápido, então os dois precisam caber no celular.">
        <Picker
          title="Modelo poderoso"
          options={[
            {id: NONE, label: 'Nenhum: o rápido faz tudo'},
            ...strong.map(model => ({id: model.id, label: label(model)})),
          ]}
          value={powerful?.id ?? NONE}
          onChange={id =>
            jarvisSettings.setStrongModelId(id === NONE ? null : id)
          }
        />
        {powerful ? null : (
          <Hint>
            Sem um modelo aqui, o rápido faz tudo sozinho, e um muito pequeno
            costuma entender errado.
          </Hint>
        )}
        {isUncompressed(powerful) ? <Hint>{UNCOMPRESSED}</Hint> : null}
        {powerful && jarvisSettings.strongProblem ? (
          <Hint>{jarvisSettings.strongProblem}</Hint>
        ) : null}
      </Block>
      {paused ? (
        <Block
          title="Tarefa parada no meio"
          hint={`“${paused.task}”. Para retomar, toque na bolinha e diga “continua”.`}>
          <Button
            mode="outlined"
            onPress={() => jarvisSettings.setUnfinishedJob('')}>
            Cancelar essa tarefa
          </Button>
        </Block>
      ) : null}
      <Block
        title="Sobre você"
        hint="Uma coisa por linha. Ele usa para saber do que você gosta ou qual app prefere, e completa sozinho quando você conta. Fica só no celular.">
        <TextInput
          mode="outlined"
          multiline
          accessibilityLabel="Sobre você"
          placeholder={'música: Spotify\nmoro em Campinas'}
          value={jarvisSettings.profile}
          onChangeText={jarvisSettings.setProfile}
        />
      </Block>
      <Block
        title="Caminhos aprendidos"
        hint={
          habits === 0
            ? 'Quando uma tarefa dá certo, ele guarda o caminho e na próxima vez repete sem pensar.'
            : `${habits} ${habits === 1 ? 'tarefa que ele repete' : 'tarefas que ele repete'} sem pensar. Se uma falhar, ele esquece sozinho.`
        }>
        {habits > 0 ? (
          <Button
            mode="outlined"
            onPress={learned.run(async () => {
              jarvisSettings.setHabits('');
              return 'Esqueci todos.';
            })}>
            Esquecer todos
          </Button>
        ) : null}
        {learned.message}
      </Block>
      <Block
        title="Bloco de notas"
        hint="Uma nota por linha. Ele consulta em qualquer pedido. Também dá para dizer “anota que...”. Não guarde senhas.">
        <TextInput
          mode="outlined"
          multiline
          accessibilityLabel="Bloco de notas"
          placeholder="Minha vaga é a 12"
          value={jarvisSettings.keptNotes}
          onChangeText={jarvisSettings.setKeptNotes}
        />
      </Block>
      <Block
        title="Conversa"
        hint="Fica no chat “Jarvis (voz)”. Ele lembra das últimas mensagens do dia.">
        <Button
          mode="outlined"
          disabled={!jarvisSettings.chatId}
          onPress={run(async () => {
            await startNewChat();
            return 'Pronto: a próxima fala começa uma conversa nova.';
          })}>
          Começar conversa nova
        </Button>
        {message}
      </Block>
      <Toggle
        title="Continuar escutando"
        hint="Depois de cada resposta ele já ouve de novo, sem tocar na bolinha."
        value={jarvisSettings.continuous}
        onChange={jarvisSettings.setContinuous}
      />
    </Panel>
  );
});
