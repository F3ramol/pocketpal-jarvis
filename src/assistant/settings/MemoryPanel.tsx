import React from 'react';

import {observer} from 'mobx-react';
import {Button, TextInput} from 'react-native-paper';

import {modelStore} from '../../store';
import {parseJob, pausedJob} from '../core/job';
import {startNewChat} from '../session/chat';

import {jarvisSettings} from './jarvisSettings';
import {Block, Panel, Picker, Toggle, useTask} from './ui';

/** Picks whatever model PocketPal is using. */
const SAME = 'same';

/** Who thinks, and what it remembers. */
export const MemoryPanel = observer(() => {
  const {run, message} = useTask();
  const models = modelStore.availableModels;
  const chosen = models.find(model => model.id === jarvisSettings.modelId);
  const notes = jarvisSettings.keptNotes
    .split('\n')
    .filter(line => line.trim()).length;
  const paused = pausedJob(parseJob(jarvisSettings.unfinishedJob));
  const summary = [
    chosen?.name ?? 'Mesmo modelo do chat',
    notes === 0 ? 'nenhuma nota' : `${notes} ${notes === 1 ? 'nota' : 'notas'}`,
  ].join(', ');

  return (
    <Panel title="Pensar e lembrar" summary={summary} collapsible>
      <Block
        title="Modelo"
        hint="Quem entende seus pedidos. Os menores respondem mais rápido.">
        <Picker
          title="Modelo"
          options={[
            {id: SAME, label: 'O mesmo do chat'},
            ...models.map(({id, name}) => ({id, label: name})),
          ]}
          value={chosen?.id ?? SAME}
          onChange={id => jarvisSettings.setModelId(id === SAME ? null : id)}
        />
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
