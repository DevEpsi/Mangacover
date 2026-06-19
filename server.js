/* ============================================================
   MANGACOVER — serveur de jeu (Node.js, zéro dépendance)
   HTTP + Server-Sent Events. Toute la logique et les rôles
   secrets restent côté serveur (anti-triche).
   Lancement :  node server.js   →   http://localhost:8080
   ============================================================ */
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 8080;
const INDEX = fs.readFileSync(path.join(__dirname, "public", "index.html"));

/* ---------- duos de personnages (Civil / Undercover) ---------- */
const PAIRS = [
  ["Monkey D. Luffy","Naruto Uzumaki"],["Son Goku","Naruto Uzumaki"],["Son Goku","Vegeta"],
  ["Naruto Uzumaki","Sasuke Uchiwa"],["Sasuke Uchiwa","Vegeta"],["Roronoa Zoro","Sanji"],
  ["Ichigo Kurosaki","Naruto Uzumaki"],["Light Yagami","Lelouch vi Britannia"],["L Lawliet","Shikamaru Nara"],
  ["Saitama","Mob (Shigeo Kageyama)"],["Levi Ackerman","Mikasa Ackerman"],["Eren Jäger","Sasuke Uchiwa"],
  ["Tanjiro Kamado","Izuku Midoriya"],["Izuku Midoriya","Naruto Uzumaki"],["Katsuki Bakugo","Vegeta"],
  ["Killua Zoldyck","Sasuke Uchiwa"],["Gon Freecss","Naruto Uzumaki"],["Hisoka","Dabi"],
  ["Itachi Uchiwa","Madara Uchiwa"],["All Might","Saitama"],["Roronoa Zoro","Kenshin Himura"],
  ["Yusuke Urameshi","Ichigo Kurosaki"],["Edward Elric","Izuku Midoriya"],["Satoru Gojo","Sosuke Aizen"],
  ["Yuji Itadori","Tanjiro Kamado"],["Megumi Fushiguro","Sasuke Uchiwa"],["Sukuna","Madara Uchiwa"],
  ["Thorfinn","Guts"],["Guts","Levi Ackerman"],["Kenpachi Zaraki","Katsuki Bakugo"],
  ["Erza Scarlet","Mikasa Ackerman"],["Nami","Nico Robin"],["Hinata Hyuga","Orihime Inoue"],
  ["Shanks","Dracule Mihawk"],["Portgas D. Ace","Sabo"],["Kakashi Hatake","Jiraiya"],
  ["Trafalgar Law","Roronoa Zoro"],["Asta","Izuku Midoriya"],["Rimuru Tempest","Ainz Ooal Gown"],
  ["Goku Black","Frieza"],["Inosuke Hashibira","Katsuki Bakugo"],["Zenitsu Agatsuma","Usopp"],
  ["Vinsmoke Sanji","Rock Lee"],["Gintoki Sakata","Kakashi Hatake"],["Yami Sukehiro","Kenpachi Zaraki"]
];

/* ---------- utilitaires ---------- */
const rooms = new Map();           // code -> room
const rid = () => Math.random().toString(36).slice(2, 9);
const code4 = () => { const A="ABCDEFGHJKLMNPRSTUVWXYZ"; let s=""; for(let i=0;i<4;i++) s+=A[(Math.random()*A.length)|0]; return s; };
const clean = (s,max) => String(s==null?"":s).replace(/[<>]/g,"").trim().slice(0,max);
function shuffle(a){ a=a.slice(); for(let i=a.length-1;i>0;i--){const j=(Math.random()*(i+1))|0;[a[i],a[j]]=[a[j],a[i]];} return a; }
const undercoverDefault = n => (n<=5 ? 1 : 2);
const maxUndercover = n => Math.max(1, Math.floor((n-1)/2));

/* ---------- logique de jeu (autoritaire) ---------- */
function createRoom(name){
  let code; do { code = code4(); } while (rooms.has(code));
  const pid = rid();
  const room = {
    code, hostId: pid, phase:"lobby", round:0,
    players:[{ pid, name, alive:true, isUndercover:false, character:null, connected:false }],
    turnOrder:[], currentTurnIndex:0, clues:{}, votes:{},
    lastElim:null, winner:null, undercoverCount:1, pairTheme:null,
    clients:new Map(), lastActive:Date.now()
  };
  rooms.set(code, room);
  return { room, pid };
}

function joinRoom(code, name){
  const room = rooms.get(code);
  if(!room) return { error:"not-found" };
  if(room.phase!=="lobby") return { error:"started" };
  if(room.players.length>=10) return { error:"full" };
  const pid = rid();
  room.players.push({ pid, name, alive:true, isUndercover:false, character:null, connected:false });
  touch(room);
  return { room, pid };
}

function startGame(room){
  const ps = room.players;
  if(room.phase!=="lobby" || ps.length<3) return;
  const uc = Math.min(room.undercoverCount || undercoverDefault(ps.length), maxUndercover(ps.length));
  const pair = PAIRS[(Math.random()*PAIRS.length)|0];
  const order = shuffle(ps.map(p=>p.pid));
  const underSet = new Set(shuffle(order).slice(0, uc));
  for(const p of ps){
    p.alive = true;
    p.isUndercover = underSet.has(p.pid);
    p.character = underSet.has(p.pid) ? pair[1] : pair[0];
  }
  room.pairTheme = pair;
  room.turnOrder = order;
  room.currentTurnIndex = 0;
  room.round = 1;
  room.clues = { 1:{} };
  room.votes = { 1:{} };
  room.lastElim = null;
  room.winner = null;
  room.undercoverCount = uc;
  room.phase = "clue";
  touch(room);
}

function advanceTurn(room){
  const cl = room.clues[room.round] || {};
  const n = room.turnOrder.length;
  for(let i=1;i<=n;i++){
    const idx = (room.currentTurnIndex+i)%n;
    const pid = room.turnOrder[idx];
    const p = room.players.find(x=>x.pid===pid);
    if(p && p.alive && !(pid in cl)){ room.currentTurnIndex = idx; return; }
  }
}
function firstAliveIndex(room){
  for(let i=0;i<room.turnOrder.length;i++){
    const p = room.players.find(x=>x.pid===room.turnOrder[i]);
    if(p && p.alive) return i;
  }
  return 0;
}

function submitClue(room, pid, text){
  if(room.phase!=="clue") return;
  if(room.turnOrder[room.currentTurnIndex]!==pid) return;
  const p = room.players.find(x=>x.pid===pid);
  if(!p || !p.alive) return;
  const cl = room.clues[room.round] || (room.clues[room.round]={});
  if(pid in cl) return;
  cl[pid] = clean(text,40) || "—";
  advanceTurn(room);
  maybeCloseClues(room);
  touch(room);
}
function skipClue(room){
  if(room.phase!=="clue") return;
  const cur = room.turnOrder[room.currentTurnIndex];
  const cl = room.clues[room.round] || (room.clues[room.round]={});
  if(!(cur in cl)) cl[cur] = "—";
  advanceTurn(room);
  maybeCloseClues(room);
  touch(room);
}
function maybeCloseClues(room){
  const cl = room.clues[room.round] || {};
  const aliveIds = room.players.filter(p=>p.alive).map(p=>p.pid);
  if(aliveIds.length && aliveIds.every(id=>id in cl)) room.phase = "vote";
}

function submitVote(room, pid, target){
  if(room.phase!=="vote") return;
  const p = room.players.find(x=>x.pid===pid);
  if(!p || !p.alive) return;
  const t = room.players.find(x=>x.pid===target);
  if(!t || !t.alive || target===pid) return;
  const v = room.votes[room.round] || (room.votes[room.round]={});
  v[pid] = target;
  const aliveIds = room.players.filter(p=>p.alive).map(p=>p.pid);
  if(aliveIds.length && aliveIds.every(id=>id in v)) resolveVotes(room);
  touch(room);
}
function resolveVotes(room){
  const v = room.votes[room.round] || {};
  const tally = {};
  Object.values(v).forEach(t=>{ if(t) tally[t]=(tally[t]||0)+1; });
  let max=0, leaders=[];
  for(const [pid,c] of Object.entries(tally)){
    if(c>max){ max=c; leaders=[pid]; } else if(c===max) leaders.push(pid);
  }
  if(leaders.length===0){
    room.lastElim = { none:true };
  } else {
    const elim = leaders[(Math.random()*leaders.length)|0];
    const p = room.players.find(x=>x.pid===elim);
    p.alive = false;
    room.lastElim = { pid:p.pid, name:p.name, wasUndercover:p.isUndercover, character:p.character, tie:leaders.length>1 };
  }
  const aliveUnder = room.players.filter(p=>p.alive && p.isUndercover).length;
  const aliveCiv   = room.players.filter(p=>p.alive && !p.isUndercover).length;
  if(aliveUnder===0){ room.winner="civils"; room.phase="ended"; }
  else if(aliveUnder>=aliveCiv){ room.winner="undercover"; room.phase="ended"; }
  else { room.phase="reveal"; }
}
function nextRound(room){
  if(room.phase!=="reveal") return;
  room.round++;
  room.clues[room.round] = {};
  room.votes[room.round] = {};
  room.currentTurnIndex = firstAliveIndex(room);
  room.lastElim = null;
  room.phase = "clue";
  touch(room);
}
function resetToLobby(room){
  for(const p of room.players){ p.alive=true; p.isUndercover=false; p.character=null; }
  room.phase="lobby"; room.round=0; room.turnOrder=[]; room.currentTurnIndex=0;
  room.clues={}; room.votes={}; room.lastElim=null; room.winner=null; room.pairTheme=null;
  touch(room);
}
function setUC(room, delta){
  if(room.phase!=="lobby") return;
  const n = Math.max(room.players.length, 3);
  let uc = (room.undercoverCount || undercoverDefault(n)) + delta;
  uc = Math.min(maxUndercover(n), Math.max(1, uc));
  room.undercoverCount = uc;
  touch(room);
}
function leaveRoom(room, pid){
  const i = room.players.findIndex(p=>p.pid===pid);
  if(i<0) return;
  room.players.splice(i,1);
  const c = room.clients.get(pid);
  if(c){ try{ c.write("data: "+JSON.stringify({error:"left"})+"\n\n"); c.end(); }catch(e){} room.clients.delete(pid); }
  if(room.players.length===0){ rooms.delete(room.code); return; }
  ensureHost(room);
  touch(room);
}
function ensureHost(room){
  const host = room.players.find(p=>p.pid===room.hostId);
  if(host && host.connected) return;
  const cand = room.players.find(p=>p.connected) || room.players[0];
  if(cand) room.hostId = cand.pid;
}
function touch(room){ room.lastActive = Date.now(); broadcast(room); }

/* ---------- vue personnalisée (cache les secrets) ---------- */
function viewFor(room, pid){
  const ended = room.phase==="ended";
  const cl = room.clues[room.round] || {};
  const v  = room.votes[room.round] || {};
  const tally = {};
  Object.values(v).forEach(t=>{ if(t) tally[t]=(tally[t]||0)+1; });
  const aliveIds = room.players.filter(p=>p.alive).map(p=>p.pid);
  return {
    code: room.code, hostId: room.hostId, phase: room.phase, round: room.round,
    turnOrder: room.turnOrder, currentTurnIndex: room.currentTurnIndex,
    undercoverCount: room.undercoverCount,
    players: room.players.map(p=>({
      pid:p.pid, name:p.name, alive:p.alive, connected:p.connected,
      character: ended ? p.character : (p.pid===pid ? p.character : null),
      isUndercover: ended ? p.isUndercover : null
    })),
    clues: cl,
    tally,
    votedCount: Object.keys(v).length,
    aliveCount: aliveIds.length,
    iVoted: pid in v,
    lastElim: room.lastElim,
    winner: room.winner,
    pairTheme: ended ? room.pairTheme : null
  };
}
function broadcast(room){
  for(const [pid,res] of room.clients){
    try{ res.write("data: "+JSON.stringify(viewFor(room,pid))+"\n\n"); }catch(e){}
  }
}

/* ---------- HTTP ---------- */
function sendJSON(res, obj, code){ const b=Buffer.from(JSON.stringify(obj)); res.writeHead(code||200,{"Content-Type":"application/json","Content-Length":b.length}); res.end(b); }

function handleAction(body, res){
  const t = body.type;
  if(t==="create"){
    const name = clean(body.name,14); if(!name) return sendJSON(res,{ok:false,error:"name"});
    const { room, pid } = createRoom(name);
    return sendJSON(res,{ok:true, code:room.code, pid});
  }
  if(t==="join"){
    const name = clean(body.name,14); const code = clean(body.code,4).toUpperCase();
    if(!name) return sendJSON(res,{ok:false,error:"name"});
    const r = joinRoom(code, name);
    if(r.error) return sendJSON(res,{ok:false,error:r.error});
    return sendJSON(res,{ok:true, code, pid:r.pid});
  }
  const room = rooms.get(clean(body.code,4).toUpperCase());
  if(!room) return sendJSON(res,{ok:false,error:"not-found"});
  const pid = body.pid;
  const isHost = pid===room.hostId;
  switch(t){
    case "start":  if(isHost) startGame(room); break;
    case "setuc":  if(isHost) setUC(room, body.delta>0?1:-1); break;
    case "clue":   submitClue(room, pid, body.text); break;
    case "vote":   submitVote(room, pid, body.target); break;
    case "next":   if(isHost) nextRound(room); break;
    case "replay": if(isHost) resetToLobby(room); break;
    case "skip":   if(isHost) skipClue(room); break;
    case "force":  if(isHost && room.phase==="vote") resolveVotes(room), touch(room); break;
    case "leave":  leaveRoom(room, pid); break;
  }
  return sendJSON(res,{ok:true});
}

const server = http.createServer((req,res)=>{
  const u = new URL(req.url, "http://x");

  if(req.method==="GET" && (u.pathname==="/" || u.pathname==="/index.html")){
    res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"}); return res.end(INDEX);
  }

  if(req.method==="GET" && u.pathname==="/events"){
    const code = (u.searchParams.get("room")||"").toUpperCase();
    const pid  = u.searchParams.get("pid")||"";
    const room = rooms.get(code);
    res.writeHead(200,{
      "Content-Type":"text/event-stream","Cache-Control":"no-cache",
      "Connection":"keep-alive","X-Accel-Buffering":"no"
    });
    res.write("retry: 2000\n\n");
    if(!room || !room.players.find(p=>p.pid===pid)){
      res.write("data: "+JSON.stringify({error:"no-room"})+"\n\n"); return res.end();
    }
    const player = room.players.find(p=>p.pid===pid);
    player.connected = true;
    room.clients.set(pid, res);
    ensureHost(room);
    res.write("data: "+JSON.stringify(viewFor(room,pid))+"\n\n");
    broadcast(room);
    const ping = setInterval(()=>{ try{ res.write(": ping\n\n"); }catch(e){} }, 20000);
    req.on("close", ()=>{
      clearInterval(ping);
      if(room.clients.get(pid)===res) room.clients.delete(pid);
      if(player) player.connected = false;
      if(rooms.has(code)){ ensureHost(room); broadcast(room); }
    });
    return;
  }
 
  if(req.method==="POST" && u.pathname==="/action"){
    let data=""; req.on("data",c=>{ data+=c; if(data.length>1e4) req.destroy(); });
    req.on("end",()=>{ let body={}; try{ body=JSON.parse(data||"{}"); }catch(e){ return sendJSON(res,{ok:false,error:"bad-json"},400); } handleAction(body,res); });
    return;
  }

  res.writeHead(404,{"Content-Type":"text/plain"}); res.end("Not found");
});

/* nettoyage des salons abandonnés (aucun joueur connecté depuis 30 min) */
const sweep = setInterval(()=>{
  const now=Date.now();
  for(const [code,room] of rooms){
    const anyConn = room.players.some(p=>p.connected);
    if(!anyConn && now-room.lastActive > 30*60*1000) rooms.delete(code);
  }
}, 5*60*1000);
sweep.unref();

if(require.main===module){
  server.listen(PORT, ()=> console.log(`MANGACOVER en ligne sur http://localhost:${PORT}`));
}

/* export pour tests */
module.exports = { rooms, createRoom, joinRoom, startGame, submitClue, submitVote,
  resolveVotes, nextRound, resetToLobby, setUC, skipClue, leaveRoom, viewFor, advanceTurn };
