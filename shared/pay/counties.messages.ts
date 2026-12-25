/** Croatia's counties, by the word the tax administration's tables have for each. */
import { defineCopy } from '../i18n/copy';

const EN = {
  'Bjelovarsko-bilogorska': 'Bjelovar-Bilogora County',
  'Brodsko-posavska': 'Brod-Posavina County',
  'Dubrovačko-neretvanska': 'Dubrovnik-Neretva County',
  'Grad Zagreb': 'City of Zagreb',
  Istarska: 'Istria County',
  Karlovačka: 'Karlovac County',
  'Koprivničko-križevačka': 'Koprivnica-Križevci County',
  'Krapinsko-zagorska': 'Krapina-Zagorje County',
  'Ličko-senjska': 'Lika-Senj County',
  Međimurska: 'Međimurje County',
  'Osječko-baranjska': 'Osijek-Baranja County',
  'Požeško-slavonska': 'Požega-Slavonia County',
  'Primorsko-goranska': 'Primorje-Gorski Kotar County',
  'Šibensko-kninska': 'Šibenik-Knin County',
  'Sisačko-moslavačka': 'Sisak-Moslavina County',
  'Splitsko-dalmatinska': 'Split-Dalmatia County',
  Varaždinska: 'Varaždin County',
  'Virovitičko-podravska': 'Virovitica-Podravina County',
  'Vukovarsko-srijemska': 'Vukovar-Srijem County',
  Zadarska: 'Zadar County',
  Zagrebačka: 'Zagreb County',
} as const;

export type CountiesMessages = typeof EN;
export const COUNTIES = /* @__PURE__ */ defineCopy('i18n:counties', EN);
