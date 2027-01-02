import {tr} from './lang';
import {itemLabel} from './screen';
import {normalize} from './text';

/**
 * The screen as the model reads it: each thing that can be touched has a
 * number, and keeps it while the place is the same. So after a step only what
 * changed has to be read again, and "14" still means what it meant before.
 */

type Kind = 'botão' | 'campo' | 'campo secreto' | 'texto';

export interface ViewItem {
  /** The number the model sees. */
  id: number;
  /** The number Android gave it in the last reading. */
  android: string;
  kind: Kind;
  /** Its words, with its state: 'Wi-Fi (ligado)', 'Buscar = "arroz"'. */
  label: string;
  /** Its words alone, which stay the same when the state changes. */
  name: string;
  /** "em cima" or "embaixo" for a button of a bar. */
  where: string;
}

const LINE =
  /^(\d+) \[(botão|campo secreto|campo|texto)(?: (em cima|embaixo))?\] (.*)$/;
const STATE = / = ".*"$|(?: \((?:ligado|desligado|selecionado|inativo)\))+$/;
const MORE = '(há mais coisas: mais)';

const LABEL_CHARS = 64;
/** Things that came or went, told one by one. */
const TOLD = 10;
/** With fewer buttons than this, the texts may be what has to be touched. */
const FEW_BUTTONS = 3;
const COMMON = 6;

const parse = (screen: string): {app: string; items: ViewItem[]} => {
  const [app = '', ...lines] = screen.split('\n');
  return {
    app: app.replace(/^App: /, ''),
    items: lines.flatMap(line => {
      const [, android, kind, where = ''] = LINE.exec(line) ?? [];
      const label = itemLabel(line);
      return android && label
        ? [
            {
              id: 0,
              android,
              kind: kind as Kind,
              label,
              name: label.replace(STATE, ''),
              where,
            },
          ]
        : [];
    }),
  };
};

const same = (a: ViewItem, b: ViewItem): boolean =>
  a.kind === b.kind && a.name === b.name;

const short = (text: string): string =>
  text.length > LABEL_CHARS ? `${text.slice(0, LABEL_CHARS)}…` : text;

export interface Glance {
  /** The whole place, or only what changed in it since the last glance. */
  whole: boolean;
  text: string;
}

export class ScreenView {
  app = '';
  items: ViewItem[] = [];
  private next = 1;
  private shown = new Set<number>();
  private textsToo = false;

  /** The next glance tells the whole screen again. */
  forget(): void {
    this.items = [];
    this.app = '';
  }

  at(word: string): ViewItem | undefined {
    return this.items.find(({id}) => String(id) === word);
  }

  /** Whether some things of the screen were left out of what was told. */
  get hidesSome(): boolean {
    return this.items.some(({id}) => !this.shown.has(id));
  }

  /** What was told and can be touched or written in. */
  get touchable(): ViewItem[] {
    return this.items.filter(
      item => this.shown.has(item.id) && this.canTouch(item),
    );
  }

  private canTouch({kind}: ViewItem): boolean {
    return (
      kind === 'botão' ||
      kind === 'campo' ||
      (kind === 'texto' && this.textsToo)
    );
  }

  /** Two "Mais opções" are told apart by their order. */
  private line(item: ViewItem): string {
    const twins = this.items.filter(other => same(other, item));
    const order = twins.length > 1 ? ` (${twins.indexOf(item) + 1}º)` : '';
    const place =
      item.where === 'em cima'
        ? tr('em cima', 'top')
        : item.where === 'embaixo'
          ? tr('embaixo', 'bottom')
          : item.where;
    const where = place && ` (${place})`;
    const words = `${short(item.label)}${order}${where}`;
    if (!this.canTouch(item)) {
      return item.kind === 'campo secreto'
        ? `- ${words} [${tr('secreto', 'secret')}]`
        : `- ${words}`;
    }
    return `${item.id} ${item.kind === 'campo' ? tr('[campo] ', '[field] ') : ''}${words}`;
  }

  /**
   * Reads the screen again. `about` says which things matter when there is no
   * room for all; `limit` is in characters.
   */
  look(screen: string, about: string, limit: number): Glance {
    const {app, items} = parse(screen);
    const left = [...this.items];
    const matched = items.map(item => {
      const i = left.findIndex(old => same(old, item));
      return i < 0 ? null : left.splice(i, 1)[0]!;
    });
    const kept = matched.filter(Boolean).length;
    const isSame =
      app === this.app &&
      this.items.length > 0 &&
      kept * 2 >= Math.max(items.length, this.items.length);
    if (!isSame) {
      this.next = 1;
      this.app = app;
      this.items = items.map(item => ({...item, id: this.next++}));
      return this.whole(about, limit);
    }
    this.items = items.map((item, i) => ({
      ...item,
      id: matched[i]?.id ?? this.next++,
    }));
    const came = this.items.filter((_, i) => !matched[i]);
    const turned = this.items.filter(
      (item, i) => matched[i] && matched[i]!.label !== item.label,
    );
    const gone = left.filter(({id}) => this.shown.has(id));
    came.slice(0, TOLD).forEach(({id}) => this.shown.add(id));
    turned.forEach(({id}) => this.shown.add(id));
    const parts = [
      came.length > 0 &&
        `${tr('Apareceu', 'Appeared')}:\n${came
          .slice(0, TOLD)
          .map(item => this.line(item))
          .join('\n')}`,
      turned.length > 0 &&
        `${tr('Mudou', 'Changed')}:\n${turned.map(item => this.line(item)).join('\n')}`,
      gone.length > 0 &&
        `${tr('Sumiu', 'Gone')}: ${gone
          .slice(0, TOLD)
          .map(({label}) => short(label))
          .join('; ')}`,
      this.hidesSome && came.length > TOLD && MORE,
    ].filter(Boolean);
    return {
      whole: false,
      text:
        parts.length > 0
          ? parts.join('\n')
          : tr('A tela não mudou.', 'The screen did not change.'),
    };
  }

  private whole(about: string, limit: number): Glance {
    this.textsToo =
      this.items.filter(({kind}) => kind === 'botão' || kind === 'campo')
        .length < FEW_BUTTONS;
    const plain = new Map(
      this.items.map(item => [item, ` ${normalize(item.label)} `]),
    );
    const words = normalize(about)
      .split(' ')
      .filter(word => word.length > 2)
      .filter(word => {
        // A word that is all over the screen points at nothing.
        const found = [...plain.values()].filter(text =>
          text.includes(` ${word}`),
        );
        return found.length > 0 && found.length <= COMMON;
      });
    const rank = (item: ViewItem): number => {
      const text = plain.get(item)!;
      return words.some(word => text.includes(` ${word}`))
        ? 3
        : item.kind === 'campo' || item.where
          ? 2
          : item.kind === 'botão'
            ? 1
            : 0;
    };
    let room = limit;
    const told = this.items
      .map((item, index) => ({item, index, line: this.line(item)}))
      .sort((a, b) => rank(b.item) - rank(a.item) || a.index - b.index)
      .filter(({line}) => {
        room -= line.length + 1;
        return room >= 0;
      })
      .sort((a, b) => a.index - b.index);
    this.shown = new Set(told.map(({item}) => item.id));
    return {
      whole: true,
      text: [
        `${tr('Tela', 'Screen')}: ${this.app}`,
        ...told.map(({line}) => line),
        ...(told.length < this.items.length ? [MORE] : []),
        ...(this.items.length === 0
          ? [tr('(não dá para ler nada aqui)', '(nothing readable here)')]
          : []),
      ].join('\n'),
    };
  }
}
