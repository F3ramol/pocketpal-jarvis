import {parseJob, type Job} from './job';
import {isAboutPerson, withFact} from './profile';
import {normalize} from './text';

const MAX_DRAFT = 30;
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
  /** What is known about the person. */
  readonly profile: string;
  write: (text: string) => void;
  keep: (text: string) => void;
  /** A new order starts on a clean page, a resumed one on its own. */
  clearDraft: (notes?: readonly string[]) => void;
  /** The order being done, or stopped halfway. */
  readonly job: Job | null;
  saveJob: (job: Job | null) => void;
  /** Erases a kept note by its number, from 1. */
  erase: (number: number) => boolean;
}

/**
 * The model's notepad. A small model forgets what left its context, or gets
 * lost among old steps; what it wrote here is shown to it again at every step.
 */
export class Notebook implements Notes {
  draft: string[] = [];

  private unsaved = '';
  private unsavedProfile = '';

  constructor(
    private readonly load: () => string,
    private readonly save: (page: string) => void,
    private readonly loadJob = () => this.unsaved,
    private readonly storeJob = (job: string) => {
      this.unsaved = job;
    },
    private readonly loadProfile = () => this.unsavedProfile,
    private readonly storeProfile = (profile: string) => {
      this.unsavedProfile = profile;
    },
  ) {}

  get profile(): string {
    return this.loadProfile();
  }

  get job(): Job | null {
    return parseJob(this.loadJob());
  }

  saveJob(job: Job | null): void {
    this.storeJob(job ? JSON.stringify(job) : '');
  }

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
    if (isAboutPerson(note)) {
      this.storeProfile(withFact(this.profile, note));
    } else if (note && !this.kept.includes(note)) {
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

  clearDraft(notes: readonly string[] = []): void {
    this.draft = [...notes];
  }
}

/**
 * The notepad may grow long, but the window may not: this shows the notes that
 * have to do with `about`, then the newest, and says how many it left out.
 */
export const renderDraft = (
  {draft}: Notes,
  about = '',
  limit = Infinity,
): string => {
  if (draft.length === 0) {
    return '';
  }
  const words = new Set(
    normalize(about)
      .split(' ')
      .filter(word => word.length > 2),
  );
  const ranked = draft.map((note, index) => ({
    note,
    index,
    rank: normalize(note)
      .split(' ')
      .filter(word => words.has(word)).length,
  }));
  let room = limit;
  const shown = [...ranked]
    .sort((a, b) => b.rank - a.rank || b.index - a.index)
    .filter(({note}) => {
      room -= note.length + 3;
      return room >= 0;
    })
    .sort((a, b) => a.index - b.index);
  const hidden = draft.length - shown.length;
  return [
    'Seu bloco de notas:',
    ...shown.map(({note}) => `- ${note}`),
    ...(hidden > 0 ? [`(mais ${hidden} guardadas)`] : []),
  ].join('\n');
};

export const renderKept = ({kept}: Notes): string =>
  kept.length > 0
    ? `Notas guardadas:\n${kept.map((note, i) => `${i + 1}. ${note}`).join('\n')}`
    : '';
