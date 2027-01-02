import type {OnboardingPalModelEntry} from '../../store/onboarding/onboardingPals';

/**
 * The models tested with the assistant, offered at the first start. Nothing
 * is fixed: any model downloaded or imported in Models works the same.
 */
export interface Recommended {
  entry: OnboardingPalModelEntry;
  /** Heavy ones are offered apart, with a warning about memory. */
  heavy: boolean;
  /** Below this much memory (RAM) in the phone, it does not fit well. */
  minRamGB: number;
  /** Portuguese and English: what it is good at. */
  about: {pt: string; en: string};
}

const model = (
  repo: string,
  filename: string,
  displayName: string,
  sizeBytes: number,
  params: number,
): OnboardingPalModelEntry => ({
  tier: 'balanced',
  recommended: true,
  repo,
  filename,
  author: repo.split('/')[0],
  downloadUrl: `https://huggingface.co/${repo}/resolve/main/${filename}`,
  displayName,
  sizeBytes,
  params,
});

export const RECOMMENDED: Recommended[] = [
  {
    entry: model(
      'FadedRedStar/LFM2.5-350M-heretic-GGUF',
      'LFM2.5-350M-heretic-Q8_0.gguf',
      'LFM2.5 350M Heretic',
      379217696,
      350_000_000,
    ),
    heavy: false,
    minRamGB: 3,
    about: {
      pt: 'Leve e rápido. Bom com ferramentas (pesquisar, abrir apps) e fala português e inglês. Sem censura, com o menor desvio do original entre as versões testadas.',
      en: 'Light and fast. Good with tools (searching, opening apps) and speaks English and Portuguese. Uncensored, with the least drift from the original among the versions tested.',
    },
  },
  {
    entry: model(
      'HauhauCS/Qwen3.5-4B-Uncensored-HauhauCS-Aggressive',
      'Qwen3.5-4B-Uncensored-HauhauCS-Aggressive-Q4_K_M.gguf',
      'Qwen3.5 4B Uncensored (HauhauCS)',
      2707513696,
      4_000_000_000,
    ),
    heavy: true,
    minRamGB: 8,
    about: {
      pt: 'Bem mais esperto e melhor de lógica, sem censura. Pesado: deixa o celular lento se faltar memória.',
      en: 'Much smarter and better at logic, uncensored. Heavy: it slows the phone down when memory runs short.',
    },
  },
];

/** What the phone has: enough, or not enough, for this model. */
export const fits = (
  item: Recommended,
  ramGB: number | null,
): boolean | null => (ramGB === null ? null : ramGB >= item.minRamGB);

/**
 * The memory on the box: Android reports a little less than that (part is
 * kept for the system), so an "8 GB" phone shows about 7.4.
 */
export const ramInGB = (bytes: number): number => Math.ceil(bytes / 1024 ** 3);
