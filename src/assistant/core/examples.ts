import {normalize} from './text';

/**
 * Orders whose kind is known. The few most like what was just said are shown
 * to the model right before it chooses: a small one copies a near example far
 * better than it follows a definition. The choice is still its own.
 */
const EXAMPLES: ReadonlyArray<readonly [order: string, kind: string]> = [
  ['oi, tudo bem com você?', 'conversar'],
  ['me conta uma piada', 'conversar'],
  ['o que você acha de gatos?', 'conversar'],
  ['me dá uma ideia de presente para minha mãe', 'conversar'],
  ['obrigado, era isso', 'conversar'],
  ['o que você consegue fazer?', 'conversar'],
  ['como você se chama?', 'conversar'],
  ['quanto pesa um elefante?', 'pesquisar'],
  ['quanto que mede uma girafa?', 'pesquisar'],
  ['quantos anos vive um cachorro?', 'pesquisar'],
  ['quem descobriu o Brasil?', 'pesquisar'],
  ['qual a capital da Austrália?', 'pesquisar'],
  ['quanto está o dólar hoje?', 'pesquisar'],
  ['que dia é o jogo do Corinthians?', 'pesquisar'],
  ['o que é fotossíntese?', 'pesquisar'],
  ['por que o céu é azul?', 'pesquisar'],
  ['como faz para tirar mancha de café?', 'pesquisar'],
  ['qual a previsão do tempo para amanhã?', 'pesquisar'],
  ['quais são as notícias de hoje?', 'pesquisar'],
  ['onde fica o Monte Everest?', 'pesquisar'],
  ['abre as configurações e muda o papel de parede', 'fazer'],
  ['pesquisa tênis na Shopee e abre o primeiro', 'fazer'],
  ['curte essa foto', 'fazer'],
  ['fecha esse aviso', 'fazer'],
  ['desce a tela e clica em comentários', 'fazer'],
  ['manda um oi para a Ana no WhatsApp', 'fazer'],
  ['deixa a tela mais escura', 'fazer'],
  ['ativa o modo avião', 'fazer'],
  ['coloca esse produto no carrinho', 'fazer'],
  ['tira uma foto', 'fazer'],
  ['vê se chegou mensagem da Ana', 'ver'],
  ['o que está escrito nessa tela?', 'ver'],
  ['quanto custa o arroz no aplicativo do mercado?', 'ver'],
  ['quanto de bateria eu tenho?', 'ver'],
  ['qual foi o último e-mail que eu recebi?', 'ver'],
  ['lê essa página para mim', 'ver'],
  ['quanto é 15 por cento de 80?', 'calcular'],
  ['quanto dá 45 vezes 12?', 'calcular'],
  ['divide 300 por 7', 'calcular'],
  ['anota que minha vaga é a 12', 'anotar'],
  ['lembra que eu gosto de café sem açúcar', 'anotar'],
  ['esquece a nota da vaga', 'apagar'],
];

const SHOWN = 4;

const pieces = (text: string): Set<string> => {
  const plain = ` ${normalize(text)} `;
  const found = new Set<string>();
  for (let i = 0; i + 3 <= plain.length; i++) {
    found.add(plain.slice(i, i + 3));
  }
  return found;
};

/** 0..1, by the bits of words that both have. */
const likeness = (a: Set<string>, b: Set<string>): number => {
  const both = [...a].filter(piece => b.has(piece)).length;
  return (2 * both) / (a.size + b.size);
};

/** The closest one goes last, where a small model pays most attention. */
export const examplesLike = (order: string): string => {
  const said = pieces(order);
  return EXAMPLES.map(([text, kind]) => ({
    line: `${text} = ${kind}`,
    score: likeness(said, pieces(text)),
  }))
    .sort((a, b) => b.score - a.score)
    .slice(0, SHOWN)
    .reverse()
    .map(({line}) => line)
    .join('\n');
};
