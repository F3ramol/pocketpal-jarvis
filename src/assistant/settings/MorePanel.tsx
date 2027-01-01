import React from 'react';

import Clipboard from '@react-native-clipboard/clipboard';
import {observer} from 'mobx-react';
import {Button} from 'react-native-paper';

import {recipeBook} from '../recipes/recipes';
import {updateRecipes} from '../recipes/update';

import {jarvisSettings} from './jarvisSettings';
import {Block, Hint, More, Panel, styles, Toggle, useTask} from './ui';

/** Speed, and what is seldom touched. */
export const MorePanel = observer(() => {
  const recipes = useTask();
  const cost = useTask();
  return (
    <Panel
      title="Modo offline, velocidade e atalhos"
      summary={`${jarvisSettings.offline ? 'Offline' : 'Usando a internet'}, memória, tempo do último pedido e atalhos`}
      collapsible>
      <Toggle
        title="Modo offline"
        hint="Ligado, o Jarvis não usa a internet para nada: em vez de pesquisar, responde com o que o modelo sabe, e isso pode estar errado ou velho. Desligado, ele pesquisa no You.com ou na Wikipédia, e só as palavras da busca saem do celular. Os outros aplicativos continuam com a internet deles."
        value={jarvisSettings.offline}
        onChange={jarvisSettings.setOffline}
      />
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
        {jarvisSettings.lastLog ? (
          <More title="O que ele pensou e fez">
            <Hint>
              Fica só no celular. Mostra também o que ele ouviu e o que estava
              na tela: confira antes de copiar para alguém.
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
              return 'Copiado, com o passo a passo.';
            })}>
            Copiar
          </Button>
        ) : null}
        {cost.message}
      </Block>
      <Block
        title="Atalhos"
        hint={`O modelo pode usar quando quiser, em vez de mexer na tela: ${recipeBook()
          .receitas.map(recipe => recipe.descricao)
          .join(', ')}.`}>
        <Button
          mode="outlined"
          disabled={jarvisSettings.offline}
          onPress={recipes.run(async () =>
            (await updateRecipes())
              ? 'Atalhos atualizados.'
              : 'Você já tem as mais novas.',
          )}>
          Buscar atalhos novos
        </Button>
        {recipes.message}
      </Block>
    </Panel>
  );
});
