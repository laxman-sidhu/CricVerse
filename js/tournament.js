/* Tournament page. Everyone sees the same view; the host gets extra controls. */
(function (root) {
'use strict';
const CV = root.CV, { $, h, select, toast, cloud, store, share, pageUrl, params, accountButton } = CV.app;
const { openBox, closeBox, field, input, check, act, saveButton, emojiPicker, rulesForm, splitNames } = CV.ui;
const tid = params.get('t');
const STATUS = { draft: 'Draft', registration: 'Registration open', upcoming: 'Upcoming', live: 'Live', paused: 'Paused', completed: 'Completed', archived: 'Archived' };
const newKey = () => CV.newId().slice(0, 12);
let uid = null, t = null, matches = {}, cards = {}, requests = {}, members = {}, myRole = '', view = null, stops = [], timer;
let tab = location.hash.slice(1) || 'overview', board = 'runs', watchingHost = false;

const isHost = () => !!t && !!uid && t.info.hostUid === uid;
const canScore = () => isHost() || myRole === 'scorer';
const save = changes => cloud.updateTournament(tid, changes);
const teams = () => Object.entries(t.teams || {}).map(([id, x]) => ({ id, ...x }));
const squadOf = teamId => Object.entries(t.players || {}).map(([id, p]) => ({ id, ...p })).filter(p => p.teamId === teamId).sort((a, b) => a.name.localeCompare(b.name));
const button = (text, onclick, type = '') => h('button', { class: type, onclick }, text);
const syncInvite = () => cloud.updateInvite(t.info.joinCode, { tid, name: t.info.name, teams: Object.fromEntries(teams().map(x => [x.id, x.name])) });

function playerName(id) {
  if (!id) return '';
  if (t.players && t.players[id]) return t.players[id].name;
  for (const c of Object.values(cards)) for (const side of ['A', 'B']) {
    const p = c.teams[side].players.find(x => x.id === id);
    if (p) return p.name;
  }
  return 'Player';
}
function teamName(x) {
  if (typeof x === 'string') return t.teams && t.teams[x] ? (t.teams[x].emoji || '') + ' ' + t.teams[x].name : 'Removed team';
  if (x.winnerOf) { const f = view.fixtures.find(y => y.id === x.winnerOf); return 'Winner of ' + (f ? f.stage + ' (match ' + (f.order + 1) + ')' : x.winnerOf); }
  return x.group ? 'Group ' + x.group + ', no. ' + x.rank : 'No. ' + x.rank + ' in table';
}
const avatar = p => p.photo && p.photo.startsWith('data:image/') ? h('img', { class: 'avatar', src: p.photo, alt: '' }) : h('span', { class: 'avatar' }, p.emoji || '🏏');

/* ---- Overview, fixtures, table and statistics ---- */
function fixtureCard(f) {
  const status = { upcoming: f.date ? new Date(f.date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'Date not set', ready: 'Ready to start', live: '● LIVE', completed: f.card ? CV.resultText(f.card) : '', cancelled: 'Cancelled' }[f.state];
  const line = (team, score) => h('div', { class: 'line' + (f.winner && f.winner === team ? ' strike' : '') }, h('span', {}, teamName(team)), h('span', {}, score || ''));
  const known = typeof f.a === 'string' && typeof f.b === 'string';
  return h('div', { class: 'fixture' },
    h('div', { class: 'small dim' }, 'Match ' + (f.order + 1) + ' · ' + f.stage),
    line(f.a, f.live && f.live.a), line(f.b, f.live && f.live.b),
    h('div', { class: f.state === 'live' ? 'live' : 'small' }, status),
    f.best && h('div', { class: 'small dim' }, 'Player of the Match: ' + playerName(f.best)),
    h('div', { class: 'row', style: 'margin-top:8px' },
      f.mid && h('a', { class: 'btn', href: pageUrl('match.html', tid, f.mid) }, f.state === 'completed' ? 'Scorecard' : 'Watch'),
      f.mid && canScore() && f.state !== 'completed' && h('a', { class: 'btn main', href: pageUrl('score.html', tid, f.mid) }, 'Score'),
      isHost() && !f.mid && !f.cancelled && known && button('Start match', () => startMatch(f), 'main'),
      isHost() && button('Options', () => fixtureOptions(f))));
}

function overview() {
  const all = view.fixtures, count = state => all.filter(f => f.state === state).length, i = t.info;
  const some = (title, list) => list.length > 0 && h('section', { class: 'card' }, h('h2', {}, title), list.map(fixtureCard));
  const award = (label, id) => id && h('div', { class: 'line' }, h('span', {}, label), h('strong', {}, playerName(id)));
  const leader = view.tables.length === 1 && view.tables[0].rows.find(r => r.played > 0);
  return [
    view.champion && h('section', { class: 'card winner' }, h('div', {}, '🏆 Champions'), h('div', { class: 'score' }, teamName(view.champion)), h('p', {}, 'Runner-up: ' + teamName(view.runnerUp)),
      award('Player of the Tournament', view.awards.playerOfTournament), award('Orange Cap', view.awards.orangeCap), award('Purple Cap', view.awards.purpleCap), award('Best Fielder', view.awards.bestFielder)),
    h('section', { class: 'card' }, i.description && h('p', {}, i.description),
      h('p', { class: 'small dim' }, [i.ground, i.startDate && i.startDate + (i.endDate ? ' to ' + i.endDate : ''), view.rules.overs + ' overs', i.ballType && i.ballType + ' ball'].filter(Boolean).join(' · ')),
      h('div', { class: 'stats' }, [['Teams', teams().length], ['Matches', all.length], ['Done', count('completed')], ['Live', count('live')], ['To play', count('upcoming') + count('ready')]].map(([label, n]) => h('div', {}, h('b', {}, String(n)), h('span', { class: 'small dim' }, label)))),
      leader && !view.champion && h('p', {}, 'Current leader: ', h('strong', {}, teamName(leader.team)))),
    some('Live now', all.filter(f => f.state === 'live')), some('Next matches', all.filter(f => f.state === 'upcoming' || f.state === 'ready').slice(0, 3)),
    some('Latest results', all.filter(f => f.state === 'completed').slice(-3).reverse())
  ];
}

function fixturesTab() {
  const all = view.fixtures, stages = [...new Set(all.filter(f => !f.ko).map(f => f.stage))], knockouts = all.filter(f => f.ko);
  if (!all.length) return [h('p', { class: 'dim' }, isHost() ? 'No fixtures yet. Create them in Manage.' : 'Fixtures have not been announced yet.')];
  return [
    ...stages.map(stage => h('section', { class: 'card' }, h('h2', {}, stage), all.filter(f => !f.ko && f.stage === stage).map(fixtureCard))),
    knockouts.length > 0 && h('section', { class: 'card' }, h('h2', {}, 'Knockouts'), h('div', { class: 'bracket' },
      [...new Set(knockouts.map(f => f.round))].sort((a, b) => a - b).map(round => h('div', {}, knockouts.filter(f => f.round === round).map(f => h('div', { class: 'card' }, fixtureCard(f)))))))
  ];
}

const grid = (head, rows) => h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, head.map(x => h('th', {}, x)))), h('tbody', {}, rows.map(r => h('tr', {}, r.map(x => h('td', {}, x)))))));
const tableTab = () => view.tables.map(x => h('section', { class: 'card' }, h('h2', {}, x.group ? 'Group ' + x.group : 'Points table'),
  grid(['Team', 'P', 'W', 'L', 'T', 'NR', 'Pts', 'NRR'], x.rows.map(r => [r.position + '. ' + teamName(r.team), r.played, r.wins, r.losses, r.ties, r.noResults, h('strong', {}, String(r.points)), (r.nrr > 0 ? '+' : '') + r.nrr.toFixed(3)]))));

const BOARDS = {
  runs: ['Most runs'], highest: ['Highest score'], average: ['Batting average', 'bat'], strikeRate: ['Batting strike rate', 'bat'], fours: ['Most fours'], sixes: ['Most sixes'], fifties: ['Most fifties'], hundreds: ['Most hundreds'],
  wickets: ['Most wickets'], best: ['Best bowling figures'], economy: ['Best economy', 'bowl'], bowlingAverage: ['Bowling average', 'bowl'], bowlingStrikeRate: ['Bowling strike rate', 'bowl'], maidens: ['Most maidens'],
  catches: ['Most catches'], stumpings: ['Most stumpings'], runOuts: ['Most run-outs']
};
function statsTab() {
  const kind = BOARDS[board][1], min = kind === 'bat' ? { balls: view.rules.minBalls || 0 } : kind === 'bowl' ? { ballsBowled: view.rules.minBowled || 0 } : {};
  const list = board === 'best' ? Object.values(view.stats).filter(p => p.best && p.best.w).sort((a, b) => b.best.w - a.best.w || a.best.r - b.best.r).slice(0, 10)
    : CV.leaderboard(view.stats, board, { ascending: kind === 'bowl', min });
  const show = p => board === 'best' ? p.best.w + '/' + p.best.r : Number.isInteger(p[board]) ? String(p[board]) : p[board].toFixed(2);
  return [h('section', { class: 'card' }, field('Leaderboard', select(Object.entries(BOARDS).map(([key, x]) => [key, x[0]]), board, value => { board = value; draw(); })),
    kind && h('p', { class: 'small dim' }, kind === 'bat' ? 'At least ' + min.balls + ' balls faced' : 'At least ' + min.ballsBowled + ' balls bowled'),
    list.length ? list.map((p, i) => h('button', { class: 'person', onclick: () => profile(p.id) }, String(i + 1), h('span', { style: 'flex:1' }, playerName(p.id)), h('strong', {}, show(p)))) : h('p', { class: 'dim' }, 'Appears after the first completed match.'))];
}

/* ---- Teams and players ---- */
function teamsTab() {
  const unassigned = Object.entries(t.players || {}).filter(([, p]) => !p.teamId || !(t.teams || {})[p.teamId]).map(([id, p]) => ({ id, ...p }));
  const people = (list, captain) => list.map(p => h('button', { class: 'person', onclick: () => profile(p.id) }, avatar(p), p.name + (p.id === captain ? ' (C)' : '') + (p.jersey ? ' #' + p.jersey : '')));
  return [
    isHost() && h('div', { class: 'row', style: 'margin-bottom:12px' }, button('Add teams', addTeams, 'main'), button('Copy teams from another tournament', copyTeams)),
    ...teams().map(x => {
      const squad = squadOf(x.id), row = view.tables.flatMap(y => y.rows).find(r => r.team === x.id);
      return h('section', { class: 'card' }, h('h2', {}, teamName(x.id) + ' (' + squad.length + ')'), x.description && h('p', { class: 'small' }, x.description),
        row && row.played > 0 && h('p', { class: 'small dim' }, 'Played ' + row.played + ' · won ' + row.wins + ' · lost ' + row.losses), people(squad, x.captain),
        isHost() && h('div', { class: 'row' }, button('Add players', () => addPlayers(x.id)), button('Edit team', () => editTeam(x))));
    }),
    unassigned.length > 0 && h('section', { class: 'card' }, h('h2', {}, 'No team yet'), people(unassigned)),
    !teams().length && h('p', { class: 'dim' }, 'No teams yet.')
  ];
}

function addTeams() {
  const names = h('textarea', { placeholder: 'Lions, Tigers, Eagles' });
  openBox('Add teams', field('Team names, separated by commas or new lines', names), saveButton('Add teams', async () => {
    const used = new Set(teams().map(x => x.name.toLowerCase())), changes = {};
    for (const name of splitNames(names.value)) {
      if (used.has(name.toLowerCase())) throw new Error(name + ' is already in this tournament');
      used.add(name.toLowerCase());
      changes['teams/' + newKey()] = { name, emoji: '🏏' };
    }
    if (!Object.keys(changes).length) throw new Error('Enter at least one team');
    await save(changes); await syncInvite();
  }));
}

function editTeam(x) {
  const name = input(x.name, { maxLength: 40 }), picker = emojiPicker(x.emoji), about = input(x.description || '', { maxLength: 200 });
  const captain = select([['', 'Not chosen'], ...squadOf(x.id).map(p => [p.id, p.name])], x.captain || '');
  openBox('Edit team', field('Team name', name), picker.node, field('Captain', captain), field('Description', about),
    saveButton('Save team', async () => {
      const clean = name.value.trim();
      if (!clean || teams().some(y => y.id !== x.id && y.name.toLowerCase() === clean.toLowerCase())) throw new Error('Enter a team name that is not already used');
      await save({ ['teams/' + x.id]: { name: clean, emoji: picker.value, captain: captain.value, description: about.value.trim() } }); await syncInvite();
    }),
    h('button', { class: 'danger', style: 'margin-top:12px', onclick: () => act(async () => {
      if (view.fixtures.some(f => f.a === x.id || f.b === x.id)) throw new Error('This team is in the fixtures. Change those matches first.');
      if (!confirm('Remove ' + x.name + '? Its players will stay in the tournament without a team.')) return;
      await save({ ['teams/' + x.id]: null }); await syncInvite(); closeBox();
    }) }, 'Remove team'));
}

function addPlayers(teamId) {
  const names = h('textarea', { placeholder: 'Rahul, Akash, Pratik' });
  openBox('Add players to ' + teamName(teamId), field('Player names, separated by commas or new lines', names), saveButton('Add players', async () => {
    const used = new Set(squadOf(teamId).map(p => p.name.toLowerCase())), changes = {};
    for (const name of splitNames(names.value)) {
      if (used.has(name.toLowerCase())) throw new Error(name + ' is already in this team. Add an initial if this is someone else.');
      used.add(name.toLowerCase());
      changes['players/' + newKey()] = { name, teamId, emoji: '🏏' };
    }
    if (!Object.keys(changes).length) throw new Error('Enter at least one player');
    await save(changes);
  }));
}

function copyTeams() {
  act(async () => {
    const others = [];
    for (const id of await cloud.myTournaments()) {
      if (id === tid) continue;
      const other = await cloud.readTournament(id);
      if (other && other.teams) others.push(other);
    }
    if (!others.length) throw new Error('You have no other tournament with teams');
    openBox('Copy teams and players from', h('div', { class: 'choices' }, others.map(other => button(other.info.name, async () => {
      const changes = {}, used = new Set(teams().map(x => x.name.toLowerCase()));
      for (const [id, x] of Object.entries(other.teams)) if (!used.has(x.name.toLowerCase())) {
        changes['teams/' + id] = x;
        for (const [pid, p] of Object.entries(other.players || {})) if (p.teamId === id) changes['players/' + pid] = p;
      }
      if (await act(async () => { await save(changes); await syncInvite(); }, 'Teams copied')) closeBox();
    }))));
  });
}

function profile(id) {
  const p = (t.players || {})[id], s = view.stats[id], n = value => value === null || value === undefined ? '-' : Number.isInteger(value) ? value : value.toFixed(2);
  const content = [p && h('p', {}, avatar(p), ' ', p.teamId ? teamName(p.teamId) : 'No team', h('span', { class: 'small dim' }, ' ' + [p.role, p.batting, p.bowling].filter(Boolean).join(' · '))),
    s ? [h('h3', {}, 'Batting'), grid(['Inns', 'Runs', 'HS', 'Avg', 'SR', '4s', '6s'], [[s.innings, s.runs, s.highest, n(s.average), n(s.strikeRate), s.fours, s.sixes]]),
      h('h3', {}, 'Bowling'), grid(['Wkts', 'Runs', 'Best', 'Econ', 'Avg'], [[s.wickets, s.conceded, s.best ? s.best.w + '/' + s.best.r : '-', n(s.economy), n(s.bowlingAverage)]]),
      h('h3', {}, 'Fielding'), h('p', { class: 'small' }, 'Catches ' + s.catches + ' · Stumpings ' + s.stumpings + ' · Run-outs ' + s.runOuts)]
      : h('p', { class: 'dim' }, 'No completed matches yet.')];
  if (isHost() && p) {
    const name = input(p.name, { maxLength: 40 }), picker = emojiPicker(p.emoji), jersey = input(p.jersey || '', { maxLength: 4 });
    const team = select([['', 'No team'], ...teams().map(x => [x.id, x.name])], p.teamId || '');
    const pick = (options, value) => select([['', 'Not set'], ...options.map(x => [x, x])], value || '');
    const role = pick(['Batter', 'Bowler', 'All-rounder', 'Wicketkeeper'], p.role), batting = pick(['Right-hand bat', 'Left-hand bat'], p.batting);
    const bowling = pick(['Right-arm fast', 'Right-arm medium', 'Right-arm spin', 'Left-arm fast', 'Left-arm medium', 'Left-arm spin'], p.bowling);
    content.push(h('details', {}, h('summary', {}, 'Edit player'), h('div', { style: 'margin-top:12px' }, field('Name', name), picker.node,
      h('div', { class: 'two' }, field('Team', team), field('Jersey number', jersey), field('Role', role), field('Batting', batting), field('Bowling', bowling)),
      saveButton('Save player', async () => {
        const clean = name.value.trim();
        if (!clean) throw new Error('Enter a name');
        if (team.value && squadOf(team.value).some(x => x.id !== id && x.name.toLowerCase() === clean.toLowerCase())) throw new Error('That team already has a player with this name');
        await save({ ['players/' + id]: { name: clean, teamId: team.value, emoji: picker.value, photo: p.photo || '', jersey: jersey.value.trim(), role: role.value, batting: batting.value, bowling: bowling.value } });
      }),
      h('button', { class: 'danger', style: 'margin-top:12px', onclick: () => { if (confirm('Remove ' + p.name + '? Finished scorecards will not change.')) act(async () => { await save({ ['players/' + id]: null }); closeBox(); }, 'Removed'); } }, 'Remove player'))));
  }
  openBox(playerName(id), ...content);
}

/* ---- Fixtures ---- */
function generateFixtures() {
  const ids = teams().map(x => x.id);
  if (ids.length < 2) return toast('Add at least two teams first', true);
  if (view.fixtures.some(f => f.mid)) return toast('Matches have already started. Add or edit matches one at a time.', true);
  let format = ids.length > 2 ? 'final' : 'league';
  const groups = input(2, { type: 'number', min: 2, max: 8 }), through = input(2, { type: 'number', min: 1, max: 4 }), twice = check('Teams play each other twice', false);
  const extra = h('div', {});
  const paint = () => extra.replaceChildren(...(format === 'groups' ? [h('div', { class: 'two' }, field('Number of groups', groups), field('Teams that qualify from each group', through))] : format === 'knockout' ? [] : [twice.node]));
  paint();
  openBox('Create fixtures', field('Format', select([['league', 'League only: top of the table wins'], ['final', 'League, then top 2 play the final'], ['semis', 'League, then top 4 play semifinals'], ['groups', 'Groups, then knockouts'], ['knockout', 'Knockout only']], format, value => { format = value; paint(); })), extra,
    view.fixtures.length > 0 && h('p', { class: 'small bad' }, 'This replaces the current fixtures.'),
    saveButton('Create fixtures', async () => {
      const legs = twice.value ? 2 : 1;
      let list, groupMap = null;
      if (format === 'league') list = CV.roundRobin(ids, legs);
      if (format === 'final') list = CV.leaguePlusKnockout(ids, 2, legs);
      if (format === 'semis') list = CV.leaguePlusKnockout(ids, 4, legs);
      if (format === 'knockout') list = CV.knockout(ids);
      if (format === 'groups') { const made = CV.groupStage(ids, Number(groups.value), Number(through.value)); list = made.fixtures; groupMap = made.groups; }
      const fixtures = {};
      list.forEach(({ id, ...f }, order) => { fixtures[id] = { ...f, order, ko: id[0] === 'K', date: '' }; });
      await save({ fixtures, groups: groupMap });
      if (['draft', 'registration'].includes(t.info.status)) await save({ 'info/status': 'upcoming' });
    }));
}

const encode = x => typeof x === 'string' ? x : JSON.stringify(x);
const decode = text => text[0] === '{' ? JSON.parse(text) : text;
function editFixture(f) {
  const later = [1, 2, 3, 4].map(rank => ({ rank })).concat(view.fixtures.filter(x => x.ko && (!f || x.order < f.order)).map(x => ({ winnerOf: x.id })));
  const raw = f && t.fixtures[f.id];
  const options = [...teams().map(x => [x.id, x.name]), ...later.map(x => [encode(x), teamName(x)])];
  if (raw) for (const x of [raw.a, raw.b]) if (!options.some(o => o[0] === encode(x))) options.push([encode(x), teamName(x)]);
  const a = select(options, raw ? encode(raw.a) : options[0][0]), b = select(options, raw ? encode(raw.b) : options[1][0]);
  const stage = select(['League', 'Quarterfinal', 'Semifinal', 'Final', ...(raw && !['League', 'Quarterfinal', 'Semifinal', 'Final'].includes(raw.stage) ? [raw.stage] : [])].map(x => [x, x]), raw ? raw.stage : 'League');
  const date = input(raw ? raw.date || '' : '', { type: 'datetime-local' }), overs = input(raw && raw.overs || view.rules.overs, { type: 'number', min: 1, max: 50 }), place = input(f ? f.order + 1 : view.fixtures.length + 1, { type: 'number', min: 1 });
  openBox(f ? 'Edit match' : 'Add match', h('div', { class: 'two' }, field('Team A', a), field('Team B', b), field('Stage', stage), field('Date and time', date), field('Overs', overs), field('Match number', place)),
    saveButton('Save match', async () => {
      if (a.value === b.value) throw new Error('Choose two different teams');
      const n = Number(overs.value);
      if (!Number.isInteger(n) || n < 1 || n > 50) throw new Error('Overs must be from 1 to 50');
      const ko = ['Quarterfinal', 'Semifinal', 'Final'].includes(stage.value) || !!(raw && raw.ko && raw.stage === stage.value), id = f ? f.id : (ko ? 'K' : 'L') + newKey();
      const order = view.fixtures.map(x => x.id).filter(x => x !== id);
      order.splice(Math.max(0, Number(place.value) - 1), 0, id);
      const round = raw && raw.stage === stage.value ? raw.round : { Quarterfinal: 1, Semifinal: 2, Final: 3 }[stage.value] || 1;
      const changes = { ['fixtures/' + id]: { ...(raw || {}), a: decode(a.value), b: decode(b.value), stage: stage.value, ko, round, date: date.value, overs: n, order: order.indexOf(id) } };
      order.forEach((x, i) => { if (x !== id) changes['fixtures/' + x + '/order'] = i; });
      await save(changes);
    }));
}

function fixtureOptions(f) {
  const set = (key, value) => async () => { if (await act(() => save({ ['fixtures/' + f.id + '/' + key]: value }), 'Saved')) closeBox(); };
  const known = typeof f.a === 'string' && typeof f.b === 'string';
  openBox('Match ' + (f.order + 1), h('div', { class: 'choices' },
    !f.mid && button('Edit match', () => editFixture(f)),
    !f.mid && button(f.cancelled ? 'Restore match' : 'Cancel match', set('cancelled', f.cancelled ? null : true)),
    !f.mid && button('Delete match', () => { if (confirm('Delete this match?')) set('', null)(); }, 'danger'),
    f.mid && button('Share match link', () => share(t.info.name, pageUrl('match.html', tid, f.mid)))),
    f.ko && known && field('Team that advances (for a tie or no result)', select([['', 'Use the match result'], [f.a, teamName(f.a)], [f.b, teamName(f.b)]], t.fixtures[f.id].advance || '', value => set('advance', value || null)())),
    f.card && field('Player of the Match', select([['', 'Choose automatically'], ...['A', 'B'].flatMap(side => f.card.teams[side].players.map(p => [p.id, p.name]))], t.fixtures[f.id].potm || '', value => set('potm', value || null)())));
}

function startMatch(f) {
  if (['paused', 'completed', 'archived'].includes(t.info.status)) return toast('This tournament is ' + t.info.status + '. Change its status in Manage first.', true);
  const limit = view.rules.playersPerSide || 0;
  const sides = [['A', f.a], ['B', f.b]].map(([side, teamId]) => {
    const captain = t.teams[teamId].captain, squad = squadOf(teamId).sort((x, y) => (y.id === captain) - (x.id === captain));
    return { side, teamId, picks: squad.map((p, i) => ({ p, box: check(p.name, !limit || i < limit) })) };
  });
  const toss = select(sides.map(s => [s.side, teamName(s.teamId)]), 'A'), choice = select([['bat', 'Bat'], ['bowl', 'Bowl']], 'bat');
  const ground = input(t.info.ground || '', { maxLength: 60 }), overs = input(f.overs || view.rules.overs, { type: 'number', min: 1, max: 50 });
  openBox('Start match', h('p', { class: 'small dim' }, limit ? 'Choose up to ' + limit + ' players for each team.' : 'Untick anyone who is not playing.'),
    h('div', { class: 'two' }, sides.map(s => h('div', {}, h('h3', {}, teamName(s.teamId)), s.picks.length ? s.picks.map(x => x.box.node) : h('p', { class: 'bad' }, 'No players in this team')))),
    h('div', { class: 'two' }, field('Toss won by', toss), field('Chose to', choice), field('Ground', ground), field('Overs', overs)),
    f.ko && h('p', { class: 'small dim' }, 'A tied knockout match goes to a Super Over.'),
    h('button', { class: 'main', style: 'width:100%', onclick: () => act(async () => {
      const setupTeams = {};
      for (const s of sides) {
        const players = s.picks.filter(x => x.box.value).map(x => ({ id: x.p.id, name: x.p.name }));
        if (players.length < 2) throw new Error(t.teams[s.teamId].name + ' needs at least 2 players');
        if (limit && players.length > limit) throw new Error(t.teams[s.teamId].name + ' has more than ' + limit + ' players selected');
        setupTeams[s.side] = { name: t.teams[s.teamId].name, players };
      }
      const n = Number(overs.value), rules = { ...view.rules, overs: n, superOver: f.ko || !!view.rules.superOver };
      if (!Number.isInteger(n) || n < 1 || n > 50) throw new Error('Overs must be from 1 to 50');
      if (rules.maxOversPerBowler && rules.maxOversPerBowler * Math.min(setupTeams.A.players.length, setupTeams.B.players.length) < n) throw new Error('There are not enough bowlers for the overs limit');
      const info = {
        name: setupTeams.A.name + ' vs ' + setupTeams.B.name, stage: f.stage, fixtureId: f.id, aId: f.a, bId: f.b, ground: ground.value.trim(), date: new Date().toISOString(),
        tossWinner: toss.value, tossDecision: choice.value, batFirst: choice.value === 'bat' ? toss.value : toss.value === 'A' ? 'B' : 'A'
      }, setup = { rules, teams: setupTeams };
      const { mid } = await CV.createMatch({ store: await store, tid, info, setup });
      await cloud.saveMatch(tid, mid, info, setup);
      await save({ ['fixtures/' + f.id + '/mid']: mid, 'info/status': 'live' });
      location.href = pageUrl('score.html', tid, mid);
    }) }, 'Go to scoring'));
}

/* ---- Host tools ---- */
let qrReady;
const loadQr = () => qrReady || (qrReady = new Promise((resolve, reject) => {
  document.head.append(h('script', { src: 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js', onload: resolve, onerror: () => { qrReady = null; reject(new Error('The QR code could not load')); } }));
}));
function invite() {
  const url = team => new URL('join.html?c=' + t.info.joinCode + (team ? '&team=' + team : ''), location.href).href;
  const qr = h('div', { class: 'qr' });
  openBox('Invite players', h('div', { class: 'code' }, t.info.joinCode), h('p', { class: 'small dim' }, 'Players can scan this, open the link or type the code. You approve each request.'), qr,
    h('div', { class: 'row', style: 'margin-top:12px' }, button('Share join link', () => share('Join ' + t.info.name, url()), 'main'), button('Copy code', () => navigator.clipboard.writeText(t.info.joinCode).then(() => toast('Code copied')))),
    teams().length > 0 && h('h3', {}, 'Links for one team'), h('div', { class: 'choices' }, teams().map(x => button(teamName(x.id), () => share('Join ' + x.name, url(x.id))))));
  loadQr().then(() => { const code = root.qrcode(0, 'M'); code.addData(url()); code.make(); qr.innerHTML = code.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); }).catch(err => { qr.textContent = err.message; qr.style.color = '#000'; });
}

function editDetails() {
  const i = t.info, name = input(i.name, { maxLength: 80 }), about = h('textarea', { value: i.description || '', maxLength: 500 }), ground = input(i.ground || '', { maxLength: 60 });
  const start = input(i.startDate || '', { type: 'date' }), end = input(i.endDate || '', { type: 'date' }), picker = emojiPicker(i.emoji), isPublic = check('Anyone with the link can watch', i.visibility === 'public');
  const locked = view.fixtures.some(f => f.mid), rules = rulesForm(view.rules);
  openBox('Edit tournament', field('Name', name), picker.node, field('Description', about), h('div', { class: 'two' }, field('Ground', ground), field('Start date', start), field('End date', end)), isPublic.node,
    h('h3', {}, 'Match rules'), locked ? h('p', { class: 'small dim' }, 'Rules are locked because matches have started. You can still change the overs for each match.') : rules.nodes,
    saveButton('Save', async () => {
      if (!name.value.trim()) throw new Error('Enter a name');
      await save({
        'info/name': name.value.trim(), 'info/emoji': picker.value, 'info/description': about.value.trim(), 'info/ground': ground.value.trim(), 'info/startDate': start.value, 'info/endDate': end.value,
        'info/visibility': isPublic.value ? 'public' : 'private', ...(locked ? {} : { rules: JSON.stringify(rules.read()) })
      });
      await syncInvite();
    }));
}

function setStatus(status) {
  act(async () => {
    const changes = { 'info/status': status };
    if (status === 'completed') {
      if (view.fixtures.some(f => f.state === 'live')) throw new Error('Finish the live match first');
      if (!view.champion && !confirm('There is no champion yet. Complete the tournament anyway?')) return;
      const plain = id => id && t.teams[id] ? t.teams[id].name : '';
      changes['info/championName'] = plain(view.champion); changes['info/runnerUpName'] = plain(view.runnerUp);
    }
    await save(changes);
  }, 'Status updated');
}

function duplicate() {
  if (!confirm('Create a new tournament with the same rules, teams and players?')) return;
  act(async () => {
    const i = t.info;
    const made = await cloud.createTournament({ name: (i.name + ' (copy)').slice(0, 80), kind: 'tournament', emoji: i.emoji || '', description: i.description || '', ground: i.ground || '', ballType: i.ballType || '', visibility: i.visibility, rules: view.rules });
    if (t.teams) await cloud.updateTournament(made.tid, { teams: t.teams, players: t.players || null });
    await cloud.updateInvite(made.code, { tid: made.tid, name: (i.name + ' (copy)').slice(0, 80), teams: Object.fromEntries(teams().map(x => [x.id, x.name])) });
    location.href = 'tournament.html?t=' + made.tid + '#manage';
  });
}

function manageTab() {
  const waiting = Object.entries(requests).filter(([, r]) => r.status === 'pending'), people = Object.entries(members), info = t.info;
  const approve = (id, r) => act(async () => {
    if (r.teamId && squadOf(r.teamId).some(p => p.name.toLowerCase() === r.name.toLowerCase()) && !confirm(r.name + ' is already in this team. Add another player with the same name?')) return;
    await cloud.decideJoin(tid, id, r, true); toast(r.name + ' added');
  });
  return [
    waiting.length > 0 && h('section', { class: 'card' }, h('h2', {}, 'Join requests (' + waiting.length + ')'), waiting.map(([id, r]) => h('div', { class: 'fixture row between' },
      h('span', {}, avatar(r), ' ' + r.name + (r.teamId ? ' for ' + teamName(r.teamId) : ' (no team chosen)')), h('span', { class: 'row' }, button('Approve', () => approve(id, r), 'main'), button('Reject', () => act(() => cloud.decideJoin(tid, id, r, false), 'Rejected')))))),
    h('section', { class: 'card' }, h('h2', {}, 'Set up'), h('p', { class: 'small dim' }, '1. Add teams and players. 2. Create fixtures. 3. Start each match from Fixtures.'),
      h('div', { class: 'row' }, button('Invite players', invite, 'main'), button('Teams and players', () => { location.hash = 'teams'; }), button('Create fixtures', generateFixtures), teams().length > 1 && button('Add one match', () => editFixture(null)), button('Edit details and rules', editDetails))),
    h('section', { class: 'card' }, h('h2', {}, 'Status'), field('Tournament status', select(Object.entries(STATUS), info.status, setStatus)),
      view.champion && info.status !== 'completed' && info.status !== 'archived' && button('Complete tournament', () => setStatus('completed'), 'main'),
      h('p', { class: 'small dim' }, 'Pausing, completing or archiving never deletes any records.')),
    people.length > 0 && h('section', { class: 'card' }, h('h2', {}, 'Who can score'), h('p', { class: 'small dim' }, 'Only make someone a scorer if you trust them. They can score and correct every match here.'),
      people.map(([id, m]) => h('div', { class: 'line' }, h('span', {}, m.playerId ? playerName(m.playerId) : 'Member'), button(m.role === 'scorer' ? 'Remove as scorer' : 'Make scorer', () => act(() => cloud.setRole(tid, id, m.role === 'scorer' ? 'player' : 'scorer'), 'Updated'))))),
      CV.archive.card({ tid, t, view, matches, cards, redraw: later }),
    h('section', { class: 'card' }, h('h2', {}, 'Other'), h('div', { class: 'row' }, button('Duplicate tournament', duplicate), button('Delete tournament', () => {
      if (prompt('This permanently deletes every match and scorecard. Type DELETE to continue.') === 'DELETE') act(async () => { await cloud.deleteTournament(tid); location.href = 'tournaments.html'; });
    }, 'danger')))
  ];
}

/* ---- Page ---- */
const TABS = { overview: ['Overview', overview], fixtures: ['Fixtures', fixturesTab], table: ['Points table', tableTab], stats: ['Leaderboards', statsTab], teams: ['Teams', teamsTab], manage: ['Manage', manageTab] };
function draw() {
  if (!t) return;
  view = CV.tournamentView(t, cards, matches);
  if (!TABS[tab] || (tab === 'manage' && !isHost())) tab = 'overview';
  document.title = t.info.name + ' | CricVerse';
  $('title').textContent = (t.info.emoji || '🏆') + ' ' + t.info.name;
  $('status').textContent = STATUS[t.info.status] + (t.info.visibility === 'private' ? ' · Private' : '');
  const waiting = Object.values(requests).filter(r => r.status === 'pending').length;
  $('tabs').replaceChildren(...Object.entries(TABS).filter(([key]) => key !== 'manage' || isHost()).map(([key, x]) => button(x[0] + (key === 'manage' && waiting ? ' (' + waiting + ')' : ''), () => { location.hash = key; }, key === tab ? 'on' : '')));
  $('content').replaceChildren(...TABS[tab][1]().flat().filter(Boolean));
  $('content').className = 'tab-' + tab;
  if (isHost()) CV.archive.auto({ tid, t, view, matches, cards, redraw: later });
}
const later = () => { clearTimeout(timer); timer = setTimeout(draw, 60); };

function watchHost() {
  if (watchingHost || !isHost()) return;
  watchingHost = true;
  stops.push(cloud.watch('joinRequests/' + tid, value => { requests = value || {}; later(); }, () => {}), cloud.watch('members/' + tid, value => { members = value || {}; later(); }, () => {}));
}

function start() {
  stops.forEach(stop => stop());
  stops = []; watchingHost = false; requests = {}; members = {}; myRole = '';
  const refused = () => { if (!t) $('title').textContent = 'This tournament is private or does not exist. If you were invited, sign in or use your join link.'; };
  stops.push(
    cloud.watch('tournaments/' + tid, value => {
      if (!value) { t = null; $('title').textContent = 'Tournament not found'; $('content').replaceChildren(); $('tabs').replaceChildren(); return; }
      t = value; watchHost(); later();
    }, refused),
    cloud.watch('matches/' + tid, value => { matches = value || {}; later(); }, () => {}),
    cloud.watch('results/' + tid, value => { cards = Object.fromEntries(Object.entries(value || {}).map(([mid, text]) => [mid, JSON.parse(text)])); later(); }, () => {}));
  if (uid) stops.push(cloud.watch('members/' + tid + '/' + uid, value => { myRole = value ? value.role : ''; later(); }, () => {}));
}

addEventListener('hashchange', () => { tab = location.hash.slice(1); draw(); });
$('share').onclick = () => share(t ? t.info.name : 'CricVerse', new URL('tournament.html?t=' + encodeURIComponent(tid), location.href).href);
cloud.onOnline(online => { $('connection').textContent = online ? '' : 'Reconnecting. Scores may be out of date.'; });
accountButton($('account'));
cloud.ready().then(real => real.onUser(user => { uid = user ? user.uid : null; start(); })).catch(() => { $('title').textContent = 'Could not connect. Check your internet and refresh.'; });
})(globalThis);
