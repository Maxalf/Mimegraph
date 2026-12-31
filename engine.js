/* Game rules. No DOM and no network here, so it can be tested on its own. */
(function (root) {
  'use strict';
  const LAST = 48, FINISH = 49;
  const MODES = ['draw', 'explain', 'act'];
  // A colour picks the term on the card; its symbol says how to perform it.
  const COLORS = [
    { name: 'yellow', hex: '#FFD21F', mode: 'draw' },
    { name: 'orange', hex: '#FF8A2B', mode: 'draw' },
    { name: 'aqua', hex: '#35D0BA', mode: 'explain' },
    { name: 'blue', hex: '#4C9BFF', mode: 'explain' },
    { name: 'pink', hex: '#FF6FA8', mode: 'act' },
    { name: 'lilac', hex: '#BE93FA', mode: 'act' }
  ];
  // Eight blocks of six: every colour appears 8 times, in an irregular order.
  const TRACK = [
    0, 2, 4, 3, 1, 5, 2, 5, 0, 4, 3, 1, 4, 1, 2, 0, 5, 3, 1, 4, 3, 5, 0, 2,
    5, 3, 1, 2, 4, 0, 3, 0, 5, 1, 2, 4, 0, 5, 3, 4, 1, 2, 4, 1, 2, 5, 0, 3
  ];
  const TEAM_NAMES = ['Soot', 'Brick', 'Moss', 'Chalk'];
  const colorAt = pos => (pos >= 1 && pos <= LAST ? TRACK[pos - 1] : null);

  const parse = s => s.split(',').map(x => x.trim()).filter(Boolean);
  let POOL = null;
  function pool(level, mode) {
    if (!POOL) {
      POOL = {};
      for (const l of [3, 4, 5]) for (const m of MODES) POOL[l + m] = [...new Set(parse(root.WORDS[l][m]))];
    }
    return POOL[level + mode];
  }

  function newState(o) {
    return Object.assign({
      local: false, phase: 'lobby', players: [], host: null, nTeams: 2, three: false,
      teams: [], turn: 0, round: 0, perf: null, deck: null, card: null, term: null, open: false,
      deadline: 0, studyAt: 0, feed: [], outcome: null, before: null, bumped: [], winners: [],
      settings: { time: 60, adj: 0, exact: 'relaxed', cam: true }, seen: []
    }, o);
  }

  function makeTeams(S, names) {
    S.teams = names.map(n => ({ name: n, pos: 0, rot: 0 }));
  }
  const byId = (S, id) => S.players.find(p => p.id === id);
  const members = (S, t) => S.players.filter(p => p.team === t);

  function canStart(S) {
    if (S.players.length === 3) return { ok: true, three: true };
    const sizes = [];
    for (let i = 0; i < S.nTeams; i++) sizes.push(members(S, i).length);
    if (S.players.length < 3) return { ok: false, why: 'You need at least 3 players.' };
    if (sizes.some(n => n < 2)) return { ok: false, why: 'Every team needs at least 2 players.' };
    return { ok: true, three: false };
  }

  function beginTurn(S, team) {
    // Skip teams that have nobody connected; give up after one full lap.
    if (!S.local) {
      for (let k = 0; k < S.teams.length; k++) {
        const t = (team + k) % S.teams.length;
        if (members(S, t).some(p => p.on)) { team = t; break; }
      }
      const here = members(S, team), live = here.filter(p => p.on), T = S.teams[team];
      const list = live.length ? live : here;
      S.perf = list.length ? list[T.rot % list.length].id : null;
    }
    Object.assign(S, {
      turn: team, round: S.round + 1, phase: 'pick', deck: null, card: null, term: null, open: false,
      feed: [], outcome: null, before: null, bumped: [], winners: []
    });
  }
  function nextTurn(S) {
    S.teams[S.turn].rot++;
    beginTurn(S, (S.turn + 1) % S.teams.length);
  }

  function deal(S, level) {
    const got = {};
    const terms = COLORS.map(c => {
      const all = pool(level, c.mode), key = level + c.mode;
      const taken = got[key] = got[key] || [];
      let left = all.filter(w => !S.seen.includes(key + w) && !taken.includes(w));
      if (!left.length) { // pile used up: reshuffle it
        S.seen = S.seen.filter(k => !k.startsWith(key));
        left = all.filter(w => !taken.includes(w));
      }
      const w = left[Math.floor(Math.random() * left.length)];
      taken.push(w);
      S.seen.push(key + w);
      return { text: w, open: Math.random() < 1 / 6 };
    });
    return { value: level, terms };
  }

  const value = S => Math.max(1, S.deck + S.settings.adj);
  function choose(S, i) { S.term = i; S.open = S.three || S.card.terms[i].open; }

  function resolve(S, o) {
    if (S.before) S.teams.forEach((t, i) => { t.pos = S.before[i]; });
    else S.before = S.teams.map(t => t.pos);
    S.outcome = o; S.bumped = []; S.winners = [];
    if (o.type === 'correct') {
      const mine = S.turn, v = value(S);
      let moves;
      if (S.three) moves = [[o.team, v], [mine, v]];
      else if (!S.open) moves = [[mine, v]];
      else if (o.team === mine) moves = [[mine, 6]];
      else moves = [[o.team, 4], [mine, 2]];
      for (const [t, n] of moves) S.teams[t].pos = Math.min(FINISH, S.teams[t].pos + n);
      const movers = moves.map(m => m[0]);
      S.winners = movers.filter(t => S.teams[t].pos >= FINISH);
      if (!S.three) {
        const spots = movers.map(t => S.teams[t].pos).filter(p => p < FINISH);
        S.teams.forEach((t, i) => {
          if (!movers.includes(i) && spots.includes(t.pos)) { t.pos--; S.bumped.push(i); }
        });
      }
    }
    S.phase = S.winners.length ? 'over' : 'result';
  }

  // ---- matching typed guesses
  const norm = s => String(s).toLowerCase().replace(/œ/g, 'oe').normalize('NFD').replace(/[\u0300-\u036f'’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(w => !['a', 'an', 'the', 'to', 'your'].includes(w)).join(' ');
  function lev(a, b) {
    let p = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const c = [i];
      for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1]));
      p = c;
    }
    return p[b.length];
  }
  function matches(guess, term, exact) {
    const g = norm(guess), t = norm(term);
    if (!g || !t) return false;
    const sq = s => s.replace(/ /g, '');
    if (sq(g) === sq(t) || (' ' + g + ' ').includes(' ' + t + ' ')) return true;
    if (exact === 'strict') return false;
    const stem = s => s.split(' ').map(w => (w.length > 3 ? w.replace(/s$/, '') : w)).join('');
    const a = stem(g), b = stem(t);
    if (a === b) return true;
    return lev(a, b) <= (b.length >= 11 ? 2 : b.length >= 6 ? 1 : 0);
  }
  // A typed clue may not contain the term, a part of it, or a derived form.
  function leaks(clue, term) {
    const c = norm(clue), ws = c.split(' '), whole = norm(term).replace(/ /g, '');
    // the whole term spelled over several words, such as "light house"
    if (whole.length > 3 && ws.some((_, i) => i < ws.length - 1 && ws.slice(i).some((w, j) => ws.slice(i, i + j + 1).join('') === whole))) return true;
    const small = ['of', 'in', 'on', 'and', 'with', 'out', 'at', 'is', 'than', 'you', 'can', 'it', 'by', 'for'];
    return norm(term).split(' ').filter(w => w.length > 1 && !small.includes(w)).some(w => {
      const root = w.length > 5 ? w.slice(0, Math.max(4, w.length - 3)) : w;
      return w.length > 3 ? ws.some(x => x.includes(root)) : ws.includes(w);
    });
  }

  // ---- every change to the game goes through here
  function act(S, id, a) {
    const p = byId(S, id), all = S.local, host = all || S.host === id;
    const perf = all || S.perf === id;
    const rival = p && p.team != null && p.team !== S.turn;
    const teamOk = t => Number.isInteger(t) && t >= 0 && t < S.teams.length;
    const outcomeOk = t => teamOk(t) && (S.open ? !(S.three && t === S.turn) : t === S.turn);

    switch (a.k) {
      case 'team':
        if (S.phase !== 'lobby' || !p || !(a.team >= 0 && a.team < S.nTeams)) return false;
        p.team = a.team | 0; return true;
      case 'nTeams':
        if (S.phase !== 'lobby' || !host || ![2, 3, 4].includes(a.n)) return false;
        S.nTeams = a.n;
        S.players.forEach(q => { if (q.team >= a.n) q.team = smallest(S); });
        return true;
      case 'set':
        if (S.phase !== 'lobby' || !host || !(a.key in S.settings)) return false;
        S.settings[a.key] = a.v; return true;
      case 'kick':
        if (!host || a.id === S.host) return false;
        S.players = S.players.filter(q => q.id !== a.id);
        if (['pick', 'study', 'perform'].includes(S.phase) && S.perf === a.id) nextTurn(S);
        return true;
      case 'start': {
        if (S.phase !== 'lobby' || !host) return false;
        const c = canStart(S);
        if (!c.ok) return false;
        S.three = c.three;
        if (c.three) {
          S.players.forEach((q, i) => { q.team = i; });
          makeTeams(S, S.players.map(q => q.name));
        } else makeTeams(S, TEAM_NAMES.slice(0, S.nTeams));
        S.round = 0;
        beginTurn(S, 0); return true;
      }
      case 'deck':
        if (S.phase !== 'pick' || !perf || ![3, 4, 5].includes(a.n)) return false;
        S.deck = a.n; S.card = deal(S, a.n); S.phase = 'study'; S.studyAt = Date.now();
        { const c = colorAt(S.teams[S.turn].pos); if (c != null) choose(S, c); }
        return true;
      case 'choose':
        if (S.phase !== 'study' || !perf || S.term != null || !Number.isInteger(a.i) || !COLORS[a.i]) return false;
        choose(S, a.i); return true;
      case 'begin':
        if (S.phase !== 'study' || !perf || S.term == null) return false;
        S.phase = 'perform'; S.deadline = Date.now() + S.settings.time * 1000; return true;
      case 'guess': {
        if (S.phase !== 'perform' || !p || p.team == null || p.id === S.perf) return false;
        if (!S.open && p.team !== S.turn) return false;
        const text = String(a.text || '').trim().slice(0, 80);
        if (!text) return false;
        const ok = matches(text, S.card.terms[S.term].text, S.settings.exact);
        S.feed.push({ who: p.name, team: p.team, text, ok });
        if (S.feed.length > 60) S.feed.shift();
        if (ok) resolve(S, { type: 'correct', team: p.team, by: p.name });
        return true;
      }
      case 'clue': {
        if (S.phase !== 'perform' || !p || !perf || COLORS[S.term].mode !== 'explain') return false;
        const text = String(a.text || '').trim().slice(0, 160);
        if (!text || leaks(text, S.card.terms[S.term].text)) return false;
        S.feed.push({ who: p.name, team: p.team, text, clue: true }); return true;
      }
      case 'correct':
        if (S.phase !== 'perform' || !perf || !outcomeOk(a.team)) return false;
        resolve(S, { type: 'correct', team: a.team }); return true;
      case 'foul':
        if (S.phase !== 'perform' || !(all || rival)) return false;
        resolve(S, { type: 'foul', by: p ? p.name : null }); return true;
      case 'pass':
        if (S.phase !== 'perform' || !perf) return false;
        resolve(S, { type: 'pass' }); return true;
      case 'timeout':
        if (S.phase !== 'perform' || !host || Date.now() < S.deadline) return false;
        resolve(S, { type: 'timeout' }); return true;
      case 'rejudge':
        if (!['result', 'over'].includes(S.phase) || !host) return false;
        if (a.team === -1) resolve(S, { type: 'none' });
        else if (outcomeOk(a.team)) resolve(S, { type: 'correct', team: a.team });
        else return false;
        return true;
      case 'next':
        if (S.phase !== 'result' || !(host || perf || rival)) return false;
        nextTurn(S); return true;
      case 'skip':
        if (!['pick', 'study', 'perform'].includes(S.phase) || !host) return false;
        nextTurn(S); return true;
      case 'again':
        if (S.phase === 'lobby' || !host) return false;
        if (all) { S.teams.forEach(t => { t.pos = 0; }); S.round = 0; beginTurn(S, 0); return true; }
        S.players = S.players.filter(q => q.on);
        S.phase = 'lobby'; S.card = null; S.teams = [];
        S.players.forEach(q => { q.team = null; });
        S.players.forEach(q => { q.team = smallest(S); });
        return true;
    }
    return false;
  }

  function smallest(S) {
    const n = S.phase === 'lobby' ? S.nTeams : S.teams.length;
    let best = 0;
    for (let i = 1; i < n; i++) if (members(S, i).length < members(S, best).length) best = i;
    return best;
  }
  function join(S, id, name, peer) {
    let p = byId(S, id);
    if (p) { p.on = true; p.peer = peer; return p; }
    if (S.players.length >= 16) return null;
    name = String(name || '').trim().slice(0, 18) || 'Player';
    const base = name; let k = 2;
    while (S.players.some(q => q.name === name)) name = base + ' ' + k++;
    p = { id, name, peer, on: true, team: null };
    if (S.phase === 'lobby' || !S.three) p.team = smallest(S); // else: watches only
    S.players.push(p);
    return p;
  }

  // What one player is allowed to know. The secret never leaves the host early.
  function view(S, id) {
    const p = byId(S, id);
    const done = S.phase === 'result' || S.phase === 'over';
    const rival = p && p.team != null && p.team !== S.turn;
    const sees = S.local || done || S.perf === id || (S.phase === 'perform' && !S.open && rival);
    const v = Object.assign({}, S, {
      card: sees ? S.card : null,
      left: S.phase === 'perform' ? Math.max(0, S.deadline - Date.now()) : 0,
      study: S.phase === 'study' ? Math.max(0, S.studyAt + 10000 - Date.now()) : 0
    });
    delete v.seen; delete v.deadline; delete v.studyAt; delete v.before;
    return v;
  }

  root.Engine = { LAST, FINISH, COLORS, TRACK, TEAM_NAMES, colorAt, newState, makeTeams, beginTurn, canStart, act, join, view, value, matches, leaks, pool, byId, members };
})(typeof window !== 'undefined' ? window : globalThis);
