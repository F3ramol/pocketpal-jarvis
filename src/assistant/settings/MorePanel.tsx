import React from 'react';

import Clipboard from '@react-native-clipboard/clipboard';
import {observer} from 'mobx-react';
import {Button} from 'react-native-paper';

import {tr} from '../core/lang';
import {recipeBook} from '../recipes/recipes';
import {updateRecipes} from '../recipes/update';

import {jarvisSettings} from './jarvisSettings';
import {Block, Hint, More, Panel, styles, Toggle, useTask} from './ui';

/** Speed, the last request and shortcuts: the advanced tab. */
export const MorePanel = observer(() => {
  const recipes = useTask();
  const cost = useTask();
  return (
    <Panel
      title={tr('Velocidade e atalhos', 'Speed and shortcuts')}
      summary={tr(
        'Memória, tempo do último pedido e atalhos',
        'Memory, last request time and shortcuts',
      )}
      collapsible>
      <Toggle
        title={tr('Deixar o modelo carregado', 'Keep the model loaded')}
        hint={tr(
          'Responde mais rápido, mas ocupa memória RAM enquanto a bolinha estiver ligada. Tem prioridade sobre “Descarregar/Carregar automaticamente” das opções do chat.',
          'Answers faster, but uses RAM while the bubble is on. It takes priority over the chat’s “Auto offload/load”.',
        )}
        value={jarvisSettings.keepLoaded}
        onChange={jarvisSettings.setKeepLoaded}
      />
      <Block title={tr('Tempo do último pedido', 'Last request time')}>
        <Hint>
          {jarvisSettings.lastCost ||
            tr(
              'Aparece aqui depois de um pedido que o modelo pensou.',
              'Shows here after a request the model thought about.',
            )}
        </Hint>
        {jarvisSettings.lastLog ? (
          <More title={tr('O que ele pensou e fez', 'What it thought and did')}>
            <Hint>
              {tr(
                'Fica só no celular. Mostra também o que ele ouviu e o que estava na tela: confira antes de copiar para alguém.',
                'It stays on the phone. It also shows what it heard and what was on the screen: check before copying it to anyone.',
              )}
            </Hint>
            <Hint>{jarvisSettings.lastLog}</Hint>
          </More>
        ) : null}
        {jarvisSettings.lastCost ? (
          <Button
            compact
            mode="text"
            style={styles.start}
            onPress={cost.run(async () => {
              Clipboard.setString(
                [jarvisSettings.lastCost, jarvisSettings.lastLog]
                  .filter(Boolean)
                  .join('\n\n'),
              );
              return tr(
                'Copiado, com o passo a passo.',
                'Copied, with the steps.',
              );
            })}>
            {tr('Copiar', 'Copy')}
          </Button>
        ) : null}
        {cost.message}
      </Block>
      <Block
        title={tr('Atalhos', 'Shortcuts')}
        hint={
          tr(
            'O modelo pode usar quando quiser, em vez de mexer na tela: ',
            'The model may use them instead of working the screen: ',
          ) +
          recipeBook()
            .receitas.map(recipe => recipe.descricao)
            .join(', ') +
          '.'
        }>
        <Button
          mode="outlined"
          disabled={jarvisSettings.offline}
          onPress={recipes.run(async () =>
            (await updateRecipes())
              ? tr('Atalhos atualizados.', 'Shortcuts updated.')
              : tr(
                  'Você já tem os mais novos.',
                  'You already have the newest.',
                ),
          )}>
          {tr('Buscar atalhos novos', 'Get new shortcuts')}
        </Button>
        {recipes.message}
      </Block>
    </Panel>
  );
});
