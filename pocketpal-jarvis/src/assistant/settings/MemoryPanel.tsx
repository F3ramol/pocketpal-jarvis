import React from 'react';

import {observer} from 'mobx-react';
import {Button, TextInput} from 'react-native-paper';

import {modelStore} from '../../store';
import {parseHabits} from '../core/habits';
import {startNewChat} from '../session/chat';

import {jarvisSettings} from './jarvisSettings';
import {Block, Hint, Panel, Picker, Toggle, useTask} from './ui';

/** Picks whatever model PocketPal is using. */
const SAME = 'same';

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
  const used = chosen ?? modelStore.activeModel;
  const label = ({name, size}: (typeof models)[number]) =>
    size > 0 ? `${name} (${(size / 1e9).toFixed(1)} GB)` : name;
  const habits = parseHabits(jarvisSettings.habits).length;
  const notes = jarvisSettings.keptNotes
    .split('\n')
    .filter(line => line.trim()).length;
  const summary = [
    chosen?.name ?? 'Mesmo modelo do chat',
    jarvisSettings.thinks ? 'pensa antes de agir' : 'age direto',
    notes === 0 ? 'nenhuma nota' : `${notes} ${notes === 1 ? 'nota' : 'notas'}`,
  ].join(', ');

  return (
    <Panel title="Pensar e lembrar" summary={summary} collapsible>
      <Block
        title="Modelo"
        hint="Um modelo só faz tudo: entende, mexe no celular, pesquisa e fala. Ele usa as mesmas configurações do chat (temperatura e o resto).">
        <Picker
          title="Modelo"
          options={[
            {id: SAME, label: 'O mesmo do chat'},
            ...models.map(model => ({id: model.id, label: label(model)})),
          ]}
          value={chosen?.id ?? SAME}
          onChange={id => jarvisSettings.setModelId(id === SAME ? null : id)}
        />
        {isUncompressed(used) ? <Hint>{UNCOMPRESSED}</Hint> : null}
      </Block>
      <Toggle
        title="Pensar antes de agir"
        hint="Nos modelos que sabem pensar (como Qwen3), ele pensa antes de cada passo, como no chat. Fica mais esperto, mas demora mais para começar a falar."
        value={jarvisSettings.thinks}
        onChange={jarvisSettings.setThinks}
      />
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
            ? 'Quando uma tarefa dá certo de primeira, ele guarda o caminho e, num pedido parecido, recebe como dica.'
            : `${habits} ${habits === 1 ? 'caminho guardado' : 'caminhos guardados'} como dica. Se você repetir um pedido logo em seguida, ele esquece aquele caminho.`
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
