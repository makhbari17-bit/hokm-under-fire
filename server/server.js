const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
const rooms = new Map();
const makeCode = () => crypto.randomBytes(3).toString('hex').toUpperCase();

function snapshot(room) {
  return { code: room.code, players: [...room.players.values()].map(p => ({ id:p.id, name:p.name })) };
}
function emitRoom(room) { io.to(room.code).emit('room:update', snapshot(room)); }

io.on('connection', socket => {
  socket.on('room:create', ({name} = {}, done = () => {}) => {
    let code; do { code = makeCode(); } while (rooms.has(code));
    const room = { code, host: socket.id, players: new Map(), bots: [null,null,null,null] };
    room.players.set(socket.id, {id:socket.id, name:String(name || 'بازیکن').slice(0,18)});
    rooms.set(code, room); socket.join(code);
    done({ok:true, code, players:[...room.players.values()]}); emitRoom(room);
  });

  socket.on('room:join', ({name, code} = {}, done = () => {}) => {
    const room = rooms.get(String(code || '').toUpperCase());
    if (!room) return done({ok:false,error:'اتاقی با این کد پیدا نشد.'});
    if (room.players.size >= 4) return done({ok:false,error:'ظرفیت اتاق تکمیل است.'});
    room.players.set(socket.id, {id:socket.id, name:String(name || 'بازیکن').slice(0,18)});
    socket.join(room.code); done({ok:true, code:room.code, players:[...room.players.values()]}); emitRoom(room);
  });

  socket.on('disconnect', () => {
    for (const [code, room] of rooms) {
      if (room.players.delete(socket.id)) {
        if (room.players.size === 0) rooms.delete(code);
        else { if (room.host === socket.id) room.host = room.players.keys().next().value; emitRoom(room); }
      }
    }
  });
});

app.get('/health', (_req,res) => res.json({ok:true, rooms:rooms.size}));
app.use(express.static(require('path').join(__dirname, '../client')));
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Hokm server listening on ${PORT}`));
