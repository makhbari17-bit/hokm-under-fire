// Server-side Hokm: the server owns the deck; each player only receives their own hand.
const SEATS = { 2: [0,1], 3: [0,1,2], 4: [0,1,2,3] }; // seats 0+2 and 1+3 are teams
const rnd = n => Math.random() * n | 0;
function deck() {
  const d = [];
  for (let s=0;s<4;s++) for (let r=0;r<13;r++) d.push({s,r});
  for (let i=51;i;i--) { const j = rnd(i+1); [d[i],d[j]] = [d[j],d[i]]; }
  return d;
}
const power = (c,lead,tr) => c.s===tr ? 100+c.r : c.s===lead ? c.r : -1;
const winner = (t,tr) => t.reduce((a,b) => power(b.c,t[0].c.s,tr) > power(a.c,t[0].c.s,tr) ? b : a);
const legal = (h,t) => { const f = t.length ? h.filter(c => c.s===t[0].c.s) : []; return f.length ? f : h; };

function botCard(g,p) {
  const h = [...legal(g.hands[p],g.table)].sort((a,b) => (a.s===g.trump)-(b.s===g.trump) || a.r-b.r);
  if (!g.table.length) return h.filter(c => c.s!==g.trump).pop() || h[h.length-1];
  const best = winner(g.table,g.trump), lead = g.table[0].c.s;
  if (best.p%2 === p%2) return h[0];
  return h.find(c => power(c,lead,g.trump) > power(best.c,lead,g.trump)) || h[0];
}

function send(room) {
  const g = room.game;
  g.seats.forEach((x,me) => {
    if (x.bot) return;
    g.io.to(x.id).emit('game:state', {
      me, host: room.host===x.id, names: g.seats.map(s => s.name), bots: g.seats.map(s => s.bot), chars: g.seats.map(s => s.char),
      hand: g.hands[me], counts: g.hands.map(h => h.length), phase: g.phase, turn: g.turn,
      hakem: g.hakem, trump: g.trump, table: g.table, tricks: g.tricks, match: g.match, result: g.result
    });
  });
}
const later = (room,ms,fn) => { clearTimeout(room.game.timer); room.game.timer = setTimeout(fn,ms); };

function start(io,room) {
  const humans = [...room.players.values()], seats = [null,null,null,null];
  SEATS[humans.length].forEach((s,i) => seats[s] = { id:humans[i].id, name:humans[i].name, char:humans[i].char, bot:false });
  for (let i=0,n=1;i<4;i++) seats[i] ||= { id:null, name:'بات '+n++, bot:true };
  const used = humans.map(h => h.char), free = [0,1,2,3,4,5,6,7,8,9].filter(i => !used.includes(i));
  seats.forEach(s => { if (s.bot) s.char = free.splice(rnd(free.length),1)[0]; });
  room.game = { io, seats, match:[0,0], hakem:rnd(4) };
  round(room);
}
function round(room) {
  const g = room.game;
  Object.assign(g, { d:deck(), hands:[[],[],[],[]], table:[], tricks:[0,0], trump:null, result:null, phase:'trump', turn:g.hakem });
  g.hands[g.hakem] = g.d.splice(0,5);
  send(room); botTrump(room);
}
function botTrump(room) {
  const g = room.game;
  if (!g.seats[g.hakem].bot) return;
  later(room,1500,() => {
    const v=[0,0,0,0]; g.hands[g.hakem].forEach(c => v[c.s]+=20+c.r);
    setTrump(room, v.indexOf(Math.max(...v)));
  });
}
function setTrump(room,s) {
  const g = room.game;
  g.trump = s;
  for (let p=0;p<4;p++) g.hands[p].push(...g.d.splice(0, 13-g.hands[p].length));
  g.phase='play'; send(room); botPlay(room);
}
function botPlay(room) {
  const g = room.game;
  if (g.phase==='play' && g.seats[g.turn].bot) later(room,900+towerLeft(g),() => towerLeft(g) ? botPlay(room) : put(room, g.turn, botCard(g,g.turn)));
}
const towerLeft = g => Math.max(0,(g.towerUntil||0)-Date.now());
function maybeTower(room) { // Milad tower prank: same moment for everyone, no cards meanwhile
  const g = room.game, now = Date.now();
  if (now-(g.lastTower ||= now) < 45000 || Math.random() > .1) return;
  g.lastTower = now; g.towerUntil = now+6000;
  g.seats.forEach(x => { if (!x.bot) g.io.to(x.id).emit('tower',6000); });
}
function put(room,p,c) {
  const g = room.game;
  g.hands[p].splice(g.hands[p].indexOf(c),1); g.table.push({p,c});
  if (g.table.length < 4) { g.turn=(p+1)%4; maybeTower(room); send(room); return botPlay(room); }
  g.phase='trick'; send(room);
  later(room,1600,() => {
    const w = winner(g.table,g.trump).p;
    g.tricks[w%2]++; g.table=[]; g.turn=w;
    if (g.tricks[w%2] < 7) { g.phase='play'; send(room); return botPlay(room); }
    const team=w%2, kot=!g.tricks[1-team], pts = kot ? (team===g.hakem%2 ? 2 : 3) : 1;
    g.match[team]+=pts; g.result={team,pts,kot,over:g.match[team]>=7}; g.phase='end';
    if (team !== g.hakem%2) g.hakem=(g.hakem+1)%4;
    send(room);
  });
}
const seatOf = (room,id) => room.game.seats.findIndex(x => x.id===id);
function trump(room,id,s) {
  const g = room.game;
  if (g.phase==='trump' && seatOf(room,id)===g.hakem && [0,1,2,3].includes(s)) setTrump(room,s);
}
function play(room,id,card) {
  const g = room.game, p = seatOf(room,id);
  if (g.phase!=='play' || p!==g.turn || towerLeft(g)) return;
  const c = legal(g.hands[p],g.table).find(x => x.s===card?.s && x.r===card?.r);
  if (c) put(room,p,c);
}
function next(room,id) {
  const g = room.game;
  if (g.phase!=='end' || room.host!==id) return;
  if (g.result.over) g.match=[0,0];
  round(room);
}
function leave(room,id) { // a bot takes over a disconnected player's seat
  const g = room.game, p = seatOf(room,id);
  if (p<0) return;
  g.seats[p] = { char:g.seats[p].char, id:null, name:g.seats[p].name+' (بات)', bot:true };
  setImmediate(() => { if (!room.players.size) return; send(room);
    if (g.phase==='trump' && g.hakem===p) botTrump(room);
    else if (g.phase==='play' && g.turn===p) botPlay(room); });
}
module.exports = { start, trump, play, next, leave };
