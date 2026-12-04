// Dados FICTÍCIOS no formato documentado da API-Football, só para testes.
const L = (id, name, year, standings = true) => ({ league: { id, name, type: 'League', logo: '' }, country: { name: 'Brazil' }, seasons: [{ year, current: true, coverage: { standings } }] });
const T = (id, name) => ({ team: { id, name, logo: '' } });
const F = (id, lg, h, a, gh, ga, short, el, hour) => ({
  fixture: { id, date: `DATE${hour}`, timestamp: id, venue: { name: 'Estádio Teste', city: 'Manaus' }, status: { short, elapsed: el } },
  league: { id: lg, round: 'Rodada 1' }, teams: { home: { id: h[0], name: h[1], logo: '' }, away: { id: a[0], name: a[1], logo: '' } }, goals: { home: gh, away: ga } });
export function mockFetch(date) {
  const data = {
    '/leagues': [L(1, 'Amazonense', 2026), L(2, 'Paraense', 2026), L(3, 'Serie C', 2026), L(4, 'Paulista - A1', 2026), L(5, 'Copa Verde', 2026, false), L(6, 'Amazonense - 2', 2026)],
    '/teams?league=1': [T(10, 'Time AM A'), T(11, 'Time AM B')],
    '/teams?league=2': [T(20, 'Time PA A'), T(21, 'Time PA B')],
    '/fixtures': [
      F(1, 1, [10, 'Time AM A'], [11, 'Time AM B'], 2, 1, '2H', 70, 'T19:00:00-04:00'),
      F(2, 3, [20, 'Time PA A'], [99, 'Time SP'], null, null, 'NS', null, 'T20:00:00-04:00'),
      F(3, 3, [98, 'Time RJ'], [97, 'Time MG'], 0, 0, 'FT', 90, 'T16:00:00-04:00'),
      F(4, 4, [96, 'Time SP2'], [95, 'Time SP3'], 1, 0, 'FT', 90, 'T16:00:00-04:00'),
      F(5, 5, [94, 'Time GO'], [93, 'Time MT'], 1, 1, 'HT', 45, 'T18:00:00-04:00'),
    ],
    '/standings': [{ league: { standings: [[
      { rank: 1, team: { id: 20, name: 'Time PA A' }, points: 10, goalsDiff: 5, group: 'Grupo A', description: 'Promotion - Next Round', all: { played: 4, win: 3, draw: 1, lose: 0, goals: { for: 8, against: 3 } } },
      { rank: 2, team: { id: 99, name: 'Time SP' }, points: 4, goalsDiff: -5, group: 'Grupo A', description: 'Relegation', all: { played: 4, win: 1, draw: 1, lose: 2, goals: { for: 3, against: 8 } } },
    ]] } },
    { league: { standings: [[
      { rank: 1, team: { id: 21, name: 'Time PA B' }, points: 15, goalsDiff: 9, group: 'Grupo B', description: '', all: { played: 5, win: 5, draw: 0, lose: 0, goals: { for: 10, against: 1 } } },
    ]] } }],
  };
  return async (url) => {
    const u = new URL(url);
    let key = u.pathname;
    if (key === '/teams') key += '?league=' + u.searchParams.get('league');
    let resp = data[key] || [];
    if (u.pathname === '/fixtures') resp = JSON.parse(JSON.stringify(resp).replaceAll('DATE', date));
    return { ok: true, json: async () => ({ errors: [], response: resp }) };
  };
}
