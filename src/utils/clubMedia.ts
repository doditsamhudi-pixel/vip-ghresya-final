export const BARCA_CREST_URL = 'https://a.espncdn.com/i/teamlogos/soccer/500/83.png';

export const TOP_5_EUROPE_GIANTS = [
  {
    name: 'Man City',
    league: 'Premier League',
    logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/382.png',
    color: '#6CABDD',
  },
  {
    name: 'Inter Milan',
    league: 'Serie A',
    logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/110.png',
    color: '#010E80',
  },
  {
    name: 'Bayern',
    league: 'Bundesliga',
    logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/132.png',
    color: '#DC052D',
  },
  {
    name: 'PSG',
    league: 'Ligue 1',
    logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/160.png',
    color: '#004170',
  },
];

const COUNTRY_CODE_MAP: Record<string, string> = {
  england: 'gb-eng',
  spain: 'es',
  italy: 'it',
  germany: 'de',
  france: 'fr',
  indonesia: 'id',
  netherlands: 'nl',
  portugal: 'pt',
  belgium: 'be',
  scotland: 'gb-sct',
  turkey: 'tr',
  greece: 'gr',
  switzerland: 'ch',
  austria: 'at',
  denmark: 'dk',
  norway: 'no',
  sweden: 'se',
  poland: 'pl',
  russia: 'ru',
  romania: 'ro',
  'czech republic': 'cz',
  japan: 'jp',
  'south korea': 'kr',
  'saudi arabia': 'sa',
  australia: 'au',
  china: 'cn',
  india: 'in',
  thailand: 'th',
  malaysia: 'my',
  brazil: 'br',
  argentina: 'ar',
  usa: 'us',
  mexico: 'mx',
  'south africa': 'za',
  colombia: 'co',
  chile: 'cl',
  europe: 'eu',
};

export function getCountryFlagUrl(country: string): string | null {
  const key = country.trim().toLowerCase();
  const code = COUNTRY_CODE_MAP[key];
  if (!code) return null;
  return `https://flagcdn.com/w40/${code}.png`;
}

export function getTeamInitials(name: string): string {
  const words = name
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'FC';
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return `${words[0][0] ?? ''}${words[1][0] ?? ''}`.toUpperCase();
}
