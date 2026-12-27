import type {
  ActionReport,
  Confirm,
  runAndroidAction,
} from '../core/AndroidActions';
import {calculate} from '../core/calculator';
import {findHabit, type Habit} from '../core/habits';
import {isConfused, isEcho} from '../core/grounded';
import {pausedJob} from '../core/job';
import type {Notes} from '../core/notebook';
import type {AndroidAction} from '../core/protocol';
import {parseText, parseWords} from '../core/telegram';
import {normalize, phonetic, similarity} from '../core/text';
import {
  recipeAction,
  recipeBook,
  recipeNamed,
  type Recipe,
  type RecipeCall,
} from '../recipes/recipes';
import type {RecipeOutcome} from '../recipes/runRecipe';

import {runCycle} from './cycle';
import {cycleRequests, requests, thinkManual} from './manuals';
import {phraseQuestion} from './phrase';
import {replay} from './replay';
import {lookUp, type ResearchTools} from './research';
import {conversation, past, then, type Exchange} from './talk';
import {
  createMind,
  message,
  type Message,
  type Mind,
  type TurnOptions,
  type Who,
} from './turn';

/** What worked before, kept on the phone. */
export interface HabitBook {
  readonly all: readonly Habit[];
  learn: (habit: Habit) => void;
  forget: (habit: Habit) => void;
}

export interface AgentOptions extends TurnOptions {
  task: string;
  /** What a fast command already did, or tried, for this order. */
  progress?: ActionReport;
  /** The steps behind `progress`. */
  already?: AndroidAction[];
  history: Exchange[];
  contextTokens: number;
  confirm: Confirm;
  /** Asks aloud and waits for the answer; null when none came. */
  askPerson?: (question: string) => Promise<string | null>;
  onAction: (action: AndroidAction) => void;
  /** Off, nothing the person says leaves the phone. */
  web?: boolean;
  onSearch?: (query: string) => void;
  searchTools?: ResearchTools;
  notes?: Notes;
  habits?: HabitBook;
  /** The order takes work on the screen, and this turn of it begins. */
  onTurn?: (turn: number) => void;
  /** A sentence for the person while the work goes on; never waited for. */
  onSay?: (text: string) => void;
  runRecipe?: (call: RecipeCall) => Promise<RecipeOutcome>;
  act?: typeof runAndroidAction;
}

export interface AgentOutcome {
  answer: string;
  /** Whether anything was done on the phone. */
  acted: boolean;
  /** The first action, for the next turns to know it. */
  action?: string;
}

const KINDS = [
  'conversar',
  'pesquisar',
  'fazer',
  'ver',
  'calcular',
  'anotar',
  'apagar',
  'perguntar',
  'pensar',
  'continuar',
] as const;

const LINE_TOKENS = 50;
/** Repeating an order this soon means that it did not do. */
const REPEATED_MS = 60_000;
/** Exchanges the strong model reads: it starts from nothing every time. */
const RECENT = 2;

/** Less sure than this that the phone is needed, it thinks again. */
const SURE_OF_PHONE = 0.85;
const NOT_PHONE = new Set(['conversar', 'pesquisar', 'pensar', 'calcular']);
/** A question has to be worth interrupting the person. */
const SURE_TO_ASK = 0.6;

const lost = 'Não consegui entender. Pode repetir de outro jeito?';

/** Whether the order has these words, or something that sounds like them. */
const isSaid = (value: string, order: string): boolean => {
  const said = normalize(order).split(' ').map(phonetic);
  const words = normalize(value).split(' ').filter(Boolean);
  const found = words.filter(word =>
    said.some(other => similarity(other, phonetic(word)) >= 0.75),
  );
  return words.length > 0 && found.length * 3 >= words.length * 2;
};

/** What the order says for each blank; what is not there is left to be asked. */
const fillRecipe = async (
  mind: Mind,
  before: ReturnType<typeof conversation>,
  recipe: Recipe,
  task: string,
  who: Who,
): Promise<RecipeCall> => {
  const values: Record<string, string> = {};
  for (const [field, {pergunta}] of Object.entries(recipe.campos)) {
    const value = parseWords(
      await mind.ask(then(before, recipe.nome, requests.field(pergunta)), {
        limit: LINE_TOKENS,
        who,
      }),
    );
    if (isSaid(value, task)) {
      values[field] = value;
    }
  }
  return {recipe, values};
};

/**
 * One word says what kind of order it is; then whoever knows how does it: the
 * voice, the search, the calculator, a recipe or the hands. The strong model
 * understands and chooses, in one word or number each time; the fast one is
 * the voice. With only one model, it does both.
 */
export const runJarvisAgent = async (
  options: AgentOptions,
): Promise<AgentOutcome> => {
  const mind = createMind(options);
  try {
    return await runOrder(options, mind);
  } finally {
    // The model may be lent to somebody else after this.
    await mind.idle();
  }
};

const runOrder = async (
  options: AgentOptions,
  mind: Mind,
): Promise<AgentOutcome> => {
  const {signal, notes, habits, web = true} = options;
  const decider: Who = mind.two ? 'strong' : 'fast';

  let {task} = options;
  const known = options.progress ? null : findHabit(task, habits?.all ?? []);
  if (known) {
    if (
      Date.now() - known.habit.at < REPEATED_MS &&
      normalize(known.habit.order) === normalize(task)
    ) {
      // Asked again right away: last time was not what the person wanted.
      habits?.forget(known.habit);
    } else {
      return replay(options, mind, known);
    }
  }
  if (options.progress) {
    // Something was already done on the phone: there is nothing to choose.
    return runCycle(options, {mind});
  }

  const paused = pausedJob(notes?.job);
  const end = (answer: string, action?: string): AgentOutcome => {
    mind.say(answer);
    return {answer, acted: false, ...(action ? {action} : {})};
  };
  const nothing: AgentOutcome = {answer: '', acted: false};

  let canAsk = true;
  while (!signal.aborted) {
    const before = conversation(task, options.history, notes, mind.two);
    const kinds: string[] = KINDS.filter(
      kind =>
        (kind !== 'pensar' || mind.two) &&
        (kind !== 'continuar' || paused !== null) &&
        (kind !== 'perguntar' || canAsk) &&
        (kind !== 'apagar' || (notes?.kept.length ?? 0) > 0),
    );
    if (options.runRecipe) {
      kinds.push(...recipeBook().receitas.map(({nome}) => nome));
    }
    const choice = await mind.choose(before, kinds, decider);
    if (signal.aborted) {
      break;
    }
    let word = choice?.word ?? 'conversar';
    if (choice?.rival && choice.sure < SURE_TO_ASK && word === 'perguntar') {
      word = choice.rival;
    } else if (
      choice?.rival &&
      choice.sure < SURE_OF_PHONE &&
      (word === 'fazer' || word === 'ver') &&
      NOT_PHONE.has(choice.rival)
    ) {
      // Touching the screen for a question is the worst mistake of all.
      const need = await mind.choose(
        then(before, word, cycleRequests.needsPhone),
        ['sim', 'nao'],
        decider,
      );
      if (need?.word === 'nao') {
        word = choice.rival;
      }
    }
    /** With one model, everything goes on in the conversation it has read. */
    let thread: Message[] = [...before, message('assistant', word)];
    const line = async (request: string) => {
      thread = [...thread, message('user', request)];
      const written = parseWords(
        await mind.ask(thread, {limit: LINE_TOKENS, who: decider}),
      );
      // Saying the name of the command again is no answer.
      const text = isEcho(written, kinds) ? '' : written;
      thread = [...thread, message('assistant', text || '-')];
      return text;
    };
    const talk = async (): Promise<AgentOutcome> => {
      const text = parseText(
        await mind.ask(then(before, 'conversar', requests.talk), {
          aloud: true,
        }),
      );
      return signal.aborted ? nothing : end(text || lost);
    };
    const think = async (): Promise<AgentOutcome> => {
      const text = parseText(
        await mind.ask(
          [
            message('system', thinkManual),
            ...past(options.history.slice(-RECENT)).messages,
            message('user', task),
          ],
          {who: 'strong', aloud: true},
        ),
      );
      return signal.aborted ? nothing : end(text || lost);
    };

    switch (word) {
      case 'pensar':
        return think();
      case 'fazer':
      case 'ver':
        return runCycle(
          {...options, task},
          {chosen: {before, word}, talk, mind},
        );
      case 'continuar':
        return paused ? runCycle(options, {resume: paused, mind}) : talk();
      case 'pesquisar': {
        // Offline there are no words of a search to think about.
        const query = web ? (await line(requests.search)) || task : task;
        if (signal.aborted) {
          return nothing;
        }
        if (web) {
          options.onSearch?.(query);
        }
        const {text} = await lookUp(query, task, {
          mind,
          signal,
          web,
          aloud: true,
          onLog: options.onLog,
          tools: options.searchTools,
          ...(mind.two ? {} : {thread}),
        });
        return signal.aborted
          ? nothing
          : end(text || lost, web ? `pesquisar ${query}` : undefined);
      }
      case 'calcular': {
        const result = calculate(await line(requests.sum));
        // Not a sum the code is sure of: it takes thinking.
        return signal.aborted
          ? nothing
          : result
            ? end(result, 'calcular')
            : mind.two
              ? think()
              : talk();
      }
      case 'anotar': {
        const note = (await line(requests.note)) || task;
        if (signal.aborted) {
          return nothing;
        }
        notes?.keep(note);
        return end(`Anotei: ${note}.`, `anotar ${note}`);
      }
      case 'apagar': {
        const kept = notes?.kept ?? [];
        const picked = await mind.choose(
          then(before, word, 'Escreva só o número da nota, ou 0 se nenhuma.'),
          ['0', ...kept.map((_, i) => String(i + 1))],
          decider,
        );
        const number = Number(picked?.word ?? 0);
        const erased = !signal.aborted && notes?.erase(number);
        return end(
          erased ? `Apaguei: ${kept[number - 1]}.` : 'Não achei essa nota.',
          erased ? `apagar ${number}` : undefined,
        );
      }
      case 'perguntar': {
        canAsk = false;
        const missing = await line(requests.question);
        if (signal.aborted) {
          return nothing;
        }
        if (!missing) {
          // It cannot say what it wants to know: then it is no question.
          continue;
        }
        const question = await phraseQuestion(mind, task, missing);
        if (signal.aborted) {
          return nothing;
        }
        if (!options.askPerson) {
          return end(question);
        }
        const reply = await options.askPerson(question);
        if (!reply) {
          return end('Tudo bem, deixei para lá.');
        }
        if (isConfused(reply)) {
          continue;
        }
        task = `${task} (${question} ${reply})`;
        continue;
      }
    }

    const recipe = recipeNamed(word);
    if (!recipe || !options.runRecipe) {
      return talk();
    }
    const call = await fillRecipe(mind, before, recipe, task, decider);
    if (signal.aborted) {
      return nothing;
    }
    if (Object.keys(call.values).length === 0) {
      // Nothing it needs was said, so it was the wrong choice: asking for it
      // would be about something the person never mentioned.
      return runCycle(
        {...options, task},
        {chosen: {before, word: 'fazer'}, talk, mind},
      );
    }
    const actedAt = Date.now();
    const outcome = await options.runRecipe(call);
    options.onStep?.({modelMs: 0, actionMs: Date.now() - actedAt});
    if (signal.aborted) {
      return {answer: '', acted: true};
    }
    return outcome.kind === 'failed'
      ? runCycle({...options, task, progress: outcome.report}, {mind})
      : {...end(outcome.text, recipeAction(call)), acted: true};
  }
  return nothing;
};
