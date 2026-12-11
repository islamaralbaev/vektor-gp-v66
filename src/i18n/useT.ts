import { useGame } from '../game/store';
import { uz, en, type StringKey } from './strings';

export function translate(lang: 'uz' | 'en', key: StringKey) {
  return (lang === 'en' ? en[key] : uz[key]) ?? key;
}

export function useT() {
  const lang = useGame((s) => s.settings.lang);
  return (key: StringKey) => translate(lang, key);
}
