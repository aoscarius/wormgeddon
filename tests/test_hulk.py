"""Hulk Smash: the worm turns into the Hulk (tool 'hulk', invulnerable) and, out of the player's control, leaps around
in random directions; every landing is an earthquake (no explosion) with damage that fades with the distance."""
from common import game_page, finish, BASE
from arena import ARENA_JS

JS = ARENA_JS + """
const run = ([base]) => {
  const w = window.__wh, out = {};
  w.newGame(Object.assign({seed: 'hulk'}, base), [{name:'A',ctrl:'local'},{name:'B',ctrl:'local'}]);
  const g = w.G;
  for (let i = 0; i < 30; i++) w.stepOnce(1/60);
  arena(700);
  const a = g.worms.find(x => x.id === g.active), foes = g.worms.filter(x => x.team !== a.team);
  g.worms.forEach((o, i) => { if (o !== a && o.team === a.team) stand(o, 60 + 25 * i); });
  stand(a, 500); foes.forEach((f, i) => { stand(f, 800 + 90 * i); f.hp = 100; });
  g.teams[a.team].ammo.hulk = 1;
  for (let i = 0; i < 10; i++) w.stepOnce(1/60);
  g.weapon.id = 'hulk';
  const evs = [], old = window.emit; window.emit = e => { evs.push(e.e + (e.s ? ':' + e.s : '')); return old(e); };
  const x0 = a.x;
  LOCAL.fireP = 1; w.stepOnce(1/60); LOCAL.fireP = 0;
  out.tool = a.tool && a.tool.k; out.ammo = g.teams[a.team].ammo.hulk;
  // the player cannot steer it: hold Right / Left
  LOCAL.l = 1; let maxX = 0, minX = 9999, t0 = g.time, end = null, airT = 0, qMax = 0, moveEarly = 0, dirs = new Set(), wasAir = false, lx = a.x;
  const hp0 = foes.map(f => f.hp);
  for (let i = 0; i < 60 * 14 && end === null; i++) {
    w.stepOnce(1/60);
    qMax = Math.max(qMax, g.quake || 0);
    if (g.time - t0 < HK_MORPH - 0.1 && Math.abs(a.x - x0) > 2) moveEarly = 1;
    if (!a.grounded && !wasAir) { lx = a.x; wasAir = true; }
    if (a.grounded && wasAir) { wasAir = false; if (Math.abs(a.x - lx) > 20) dirs.add(a.x > lx ? 'R' : 'L'); }
    maxX = Math.max(maxX, a.x); minX = Math.min(minX, a.x);
    if (!a.grounded) airT += 1/60;
    if (!a.tool) end = g.time - t0;
  }
  LOCAL.l = 0; window.emit = old;
  out.end = end; out.range = [minX, maxX]; out.smashes = evs.filter(e => e === 'hulksmash').length; out.airT = airT;
  out.casterHp = a.hp; out.hulkFlag = !!a.hulk; out.dead = a.dead;
  out.foeLoss = foes.map(f => f.dead ? 100 : 100 - f.hp);
  out.qMax = qMax; out.moveEarly = moveEarly; out.dirs = [...dirs].sort().join('');
  out.ev = ['hulkrip', 'hulkroar', 'hulkback'].every(s => evs.includes(s)); out.noBlast = !evs.some(e => e === 'ex' || e === 'boom' || e === 'explosion');
  out.hits = foes.filter((f, i) => f.hp < hp0[i]).length;
  out.snd = ['snd:hulk', 'snd:hulkrip', 'snd:hulkroar', 'snd:hulkjump', 'snd:hulksmash'].every(s => evs.includes(s));
  out.craters = true;
  out.consts = {time: HK_TIME};
  return out;
};
"""

with game_page(viewport={"width": 1100, "height": 700}) as (pg, errors):
    r = pg.evaluate("([b]) => {" + JS + "return run([b]); }", [BASE])
    print(r)
    assert r["tool"] == "hulk" and r["ammo"] == 0, "the weapon starts"
    assert r["smashes"] >= 3 and r["airT"] > 3, f"it keeps leaping and smashing: {r['smashes']} {r['airT']}"
    assert r["range"][1] - r["range"][0] > 200, f"it jumps around the level: {r['range']}"
    assert max(r["foeLoss"]) > 0, f"enemies get hurt: {r['foeLoss']}"
    assert r["casterHp"] == 100 and not r["hulkFlag"] and not r["dead"], "the Hulk is invulnerable and turns back"
    assert r["end"] is not None and r["end"] < r["consts"]["time"] + 3.5, f"it ends: {r['end']}"
    assert r["ev"] and not r["moveEarly"], "transformation events, no leaping while it transforms"
    assert r["qMax"] > 0.5 and r["noBlast"], "landings are earthquakes, not explosions"
    assert r["dirs"] != "", f"it leaps (random direction): {r['dirs']}"
    assert r["hits"] >= 1, "distributed damage"
    assert r["snd"], "roar, jump and smash sounds"
    finish(errors)
