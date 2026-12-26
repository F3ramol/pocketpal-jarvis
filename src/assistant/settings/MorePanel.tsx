import React from 'react';

import Clipboard from '@react-native-clipboard/clipboard';
import {observer} from 'mobx-react';
import {Button} from 'react-native-paper';

import {recipeBook} from '../recipes/recipes';
import {updateRecipes} from '../recipes/update';

import {jarvisSettings} from './jarvisSettings';
import {Block, Hint, Panel, styles, Toggle, useTask} from './ui';

/** Speed, and what is seldom touched. */
export const MorePanel = observer(() => {
  const recipes = useTask();
  const cost = useTask();
  return (
    <Panel
      title="Velocidade e tarefas"
      summary="Memória, tempo do último pedido e tarefas prontas"
      collapsible>
      <Toggle
        title="Deixar tudo carregado"
        hint="Responde mais rápido, mas ocupa memória enquanto a bolinha estiver ligada. Vale no lugar de “Descarregar/Carregar Automaticamente”."
        value={jarvisSettings.keepLoaded}
        onChange={jarvisSettings.setKeepLoaded}
      />
      <Block title="Tempo do último pedido">
        <Hint>
          {jarvisSettings.lastCost ||
            'Aparece aqui depois de um pedido que o modelo pensou.'}
        </Hint>
        {jarvisSettings.lastCost ? (
          <Button
            compact
            mode="text"
            style={styles.start}
            onPress={cost.run(async () => {
              Clipboard.setString(jarvisSettings.lastCost);
              return 'Copiado.';
            })}>
            Copiar
          </Button>
        ) : null}
        {cost.message}
      </Block>
      <Block
        title="Tarefas prontas"
        hint={`${recipeBook()
          .receitas.map(recipe => recipe.descricao)
          .join(', ')}.`}>
        <Button
          mode="outlined"
          onPress={recipes.run(async () =>
            (await updateRecipes())
              ? 'Tarefas atualizadas.'
              : 'Você já tem as mais novas.',
          )}>
          Buscar tarefas novas
        </Button>
        {recipes.message}
      </Block>
    </Panel>
  );
});
