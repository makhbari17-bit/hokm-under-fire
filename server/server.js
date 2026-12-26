const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const crypto = require('crypto');

const game = require('./game');
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
const rooms = new Map();
const makeCode = () => crypto.randomBytes(3).toString('hex').toUpperCase();

const clean = n => String(n || '').replace(/[<>&"']/g,'').trim().slice(0,18) || 'بازیکن';

// characters 0-8 are selectable; each player gets a different one
function freeChar(room, want, self) {
  const used = [...room.players.values()].filter(p => p.id !== self).map(p => p.char);
  return Number.isInteger(want) && want >= 0 && want < 10 && !used.includes(want) ? want : [0,1,2,3,4,5,6,7,8,9].find(i => !used.includes(i));
}
function snapshot(room) {
  return { code: room.code, host: room.host, players: [...room.players.values()].map(p => ({ id:p.id, name:p.name, char:p.char })) };
}
function emitRoom(room) { io.to(room.code).emit('room:update', snapshot(room)); }

io.on('connection', socket => {
  socket.on('room:create', ({name, char} = {}, done = () => {}) => {
    let code; do { code = makeCode(); } while (rooms.has(code));
    const room = { code, host: socket.id, players: new Map(), bots: [null,null,null,null] };
    room.players.set(socket.id, {id:socket.id, name:clean(name), char:freeChar(room,char)});
    rooms.set(code, room); socket.join(code);
    done({ok:true, code, players:[...room.players.values()]}); emitRoom(room);
  });

  socket.on('room:join', ({name, code, char} = {}, done = () => {}) => {
    const room = rooms.get(String(code || '').toUpperCase());
    if (!room) return done({ok:false,error:'اتاقی با این کد پیدا نشد.'});
    if (room.game) return done({ok:false,error:'بازی این اتاق شروع شده.'});
    if (room.players.size >= 4) return done({ok:false,error:'ظرفیت اتاق تکمیل است.'});
    room.players.set(socket.id, {id:socket.id, name:clean(name), char:freeChar(room,char)});
    socket.join(room.code); done({ok:true, code:room.code, players:[...room.players.values()]}); emitRoom(room);
  });

  const myRoom = () => [...rooms.values()].find(r => r.players.has(socket.id));
  socket.on('room:char', c => { const r = myRoom(); if (r && !r.game) { r.players.get(socket.id).char = freeChar(r,c,socket.id); emitRoom(r); } });
  socket.on('game:start', () => { const r = myRoom(); if (r && r.host === socket.id && !r.game && r.players.size >= 2) game.start(io, r); });
  socket.on('game:trump', s => { const r = myRoom(); if (r?.game) game.trump(r, socket.id, s); });
  socket.on('game:play', c => { const r = myRoom(); if (r?.game) game.play(r, socket.id, c); });
  socket.on('game:next', () => { const r = myRoom(); if (r?.game) game.next(r, socket.id); });

  socket.on('disconnect', () => {
    for (const [code, room] of rooms) {
      if (room.players.delete(socket.id)) {
        if (room.game) game.leave(room, socket.id);
        if (room.players.size === 0) { clearTimeout(room.game?.timer); rooms.delete(code); }
        else { if (room.host === socket.id) room.host = room.players.keys().next().value; emitRoom(room); }
      }
    }
  });
});

app.get('/health', (_req,res) => res.json({ok:true, rooms:rooms.size}));
app.use(express.static(require('path').join(__dirname, '../client')));
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Hokm server listening on ${PORT}`));
