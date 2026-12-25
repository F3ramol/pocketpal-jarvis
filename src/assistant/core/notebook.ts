const MAX_DRAFT = 12;
const MAX_KEPT = 20;
const MAX_CHARS = 200;

const tidy = (text: string): string =>
  text.replace(/\s+/g, ' ').trim().slice(0, MAX_CHARS);

/** What the model is allowed to do with its notes. */
export interface Notes {
  /** Written while working: plan, what was found, what is left. */
  readonly draft: readonly string[];
  /** Kept until the person or the model erases it. */
  readonly kept: readonly string[];
  write: (text: string) => void;
  keep: (text: string) => void;
  /** Erases a kept note by its number, from 1. */
  erase: (number: number) => boolean;
}

/**
 * The model's notepad. A small model forgets what left its context, or gets
 * lost among old steps; what it wrote here is shown to it again at every step.
 */
export class Notebook implements Notes {
  draft: string[] = [];

  constructor(
    private readonly load: () => string,
    private readonly save: (page: string) => void,
  ) {}

  get kept(): string[] {
    return this.load().split('\n').map(tidy).filter(Boolean).slice(-MAX_KEPT);
  }

  write(text: string): void {
    const note = tidy(text);
    if (note && !this.draft.includes(note)) {
      this.draft = [...this.draft, note].slice(-MAX_DRAFT);
    }
  }

  keep(text: string): void {
    const note = tidy(text);
    if (note && !this.kept.includes(note)) {
      this.save([...this.kept, note].slice(-MAX_KEPT).join('\n'));
    }
  }

  erase(number: number): boolean {
    const {kept} = this;
    if (!kept[number - 1]) {
      return false;
    }
    this.save(kept.filter((_, i) => i !== number - 1).join('\n'));
    return true;
  }

  clearDraft(): void {
    this.draft = [];
  }
}

export const renderDraft = ({draft}: Notes): string =>
  draft.length > 0
    ? `Seu bloco de notas:\n${draft.map(note => `- ${note}`).join('\n')}`
    : '';

export const renderKept = ({kept}: Notes): string =>
  kept.length > 0
    ? `Notas guardadas:\n${kept.map((note, i) => `${i + 1}. ${note}`).join('\n')}`
    : '';

/**
 * Text on a screen could try to plant a lasting note. Only a request of the
 * person's own opens the kept page.
 */
export const mayKeep = (task: string): boolean =>
  /\b(?:anot|guard|lembr|memoriz|salv|esque[cç]|apag|nota)/i.test(task);
