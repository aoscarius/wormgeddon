"""Iron Man: click an enemy; the armor assembles (IR_ARMOR s), the worm rises slowly and straight up, hovers and charges the
repulsor (nothing is fired before IR_FIRE), then the laser follows a real ray: it burns the first worm on its line, and a wall in
the way only gets scorched (the target is spared). At the end the caster is back exactly where it started."""
from common import game_page, finish, BASE
from arena import ARENA_JS

JS = ARENA_JS + """
const run = ([base]) => {
  const w = window.__wh, out = {};
  const setup = (seed) => {
    w.newGame(Object.assign({seed}, base), [{name:'A',ctrl:'local'},{name:'B',ctrl:'local'}]);
    const g = w.G;
    for (let i = 0; i < 30; i++) w.stepOnce(1/60);
    arena(700);
    const a = g.worms.find(x => x.id === g.active), foe = g.worms.find(x => x.team !== a.team);
    g.worms.forEach((o, i) => { if (o !== a && o !== foe) stand(o, 60 + 25 * i); });
    stand(a, 500); stand(foe, 900); foe.hp = 100;
    g.teams[a.team].ammo.ironman = 1;
    for (let i = 0; i < 10; i++) w.stepOnce(1/60);
    g.weapon.id = 'ironman';
    return {g, a, foe};
  };
  const play = (s, onTick) => {
    const {g, a, foe} = s, evs = [], old = window.emit;
    window.emit = e => { evs.push(e.e + (e.s ? ':' + e.s : '')); return old(e); };
    const y0 = a.y, x0 = a.x;
    LOCAL.clicks.push({x: foe.x, y: foe.y}); w.stepOnce(1/60);
    const r = {tool: a.tool && a.tool.k, firstHit: null, minY: y0, riseStart: null, riseEnd: null};
    const t0 = g.time; let end = null;
    for (let i = 0; i < 60 * 14 && end === null; i++) {
      w.stepOnce(1/60);
      const t = g.time - t0;
      if (onTick) onTick(t);
      r.minY = Math.min(r.minY, a.y);
      if (r.firstHit === null && evs.includes('ironhit')) r.firstHit = t;
      if (r.riseStart === null && a.y < y0 - 1) r.riseStart = t;
      if (r.riseEnd === null && a.y <= y0 - IR_LIFT + 1) r.riseEnd = t;
      if (!a.tool) end = t;
    }
    window.emit = old;
    r.end = end; r.rise = y0 - r.minY; r.back = [a.x - x0, a.y - y0]; r.hits = evs.filter(e => e === 'ironhit').length; r.evs = evs;
    return r;
  };
  // 1) clear line of sight
  let s = setup('iron1'); let hp0 = s.foe.hp;
  LOCAL.clicks.push({x: 300, y: 600}); w.stepOnce(1/60); out.missTool = s.a.tool; out.missAmmo = s.g.teams[s.a.team].ammo.ironman;
  let r = play(s);
  out.clear = {tool: r.tool, rise: r.rise, firstHit: r.firstHit, riseStart: r.riseStart, riseEnd: r.riseEnd, end: r.end, back: r.back, loss: hp0 - s.foe.hp,
               snd: r.evs.includes('snd:ironman') && r.evs.includes('snd:ironlaser')};
  // 2) a wall between the caster and the target: the beam stops at it, the target is spared
  s = setup('iron2'); hp0 = s.foe.hp;
  for (let y = 200; y < 700; y++) for (let x = 690; x < 730; x++) T.mask[y * T.w + x] = 1;
  const before = T.mask.reduce((n, v) => n + v, 0);
  r = play(s);
  out.walled = {loss: hp0 - s.foe.hp, hits: r.hits, dug: before - T.mask.reduce((n, v) => n + v, 0)};
  // 3) another worm in the line of fire takes the beam instead of the target
  s = setup('iron3'); hp0 = s.foe.hp;
  const mid = s.g.worms.find(o => o !== s.a && o !== s.foe && o.team === s.a.team) || s.g.worms.find(o => o !== s.a && o !== s.foe);
  let placed = false;
  r = play(s, t => {
    if (t > IR_FIRE - 0.2 && !placed) { placed = true; const m = s.g.worms.find(o => o !== s.a && o !== s.foe && !o.dead); m.hp = 100; m.x = (s.a.x + s.foe.x) / 2; m.y = (s.a.y + s.foe.y) / 2 + 2; m.vx = m.vy = 0; m.grounded = false; out.mid = m; m.held = { y0: m.y, x0: m.x, tick: 0 }; }
  });
  out.blockedBy = out.mid ? 100 - out.mid.hp : -1; out.foeSpared = hp0 - s.foe.hp;
  out.consts = {fire: IR_FIRE, armor: IR_ARMOR, rise: IR_RISE, time: IR_TIME, lift: IR_LIFT};
  delete out.mid;
  return out;
};
"""

with game_page(viewport={"width": 1100, "height": 700}) as (pg, errors):
    r = pg.evaluate("([b]) => {" + JS + "return run([b]); }", [BASE])
    print(r)
    c, k = r["consts"], r["clear"]
    assert r["missTool"] is None and r["missAmmo"] == 1, "no enemy clicked: nothing happens"
    assert k["tool"] == "iron" and k["snd"], "the armor starts"
    assert k["riseStart"] > c["armor"] - 0.1, f"it only starts rising once the suit is assembled: {k['riseStart']}"
    assert k["riseEnd"] - k["riseStart"] > c["rise"] * 0.75, f"slow rise: {k['riseStart']} -> {k['riseEnd']}"
    assert k["firstHit"] is not None and k["firstHit"] >= c["fire"] - 0.05, f"nothing is fired before the hover: {k['firstHit']} vs {c['fire']}"
    assert k["rise"] > c["lift"] - 8, f"straight up: {k['rise']}"
    assert k["loss"] >= 20, f"the beam burns the target when the way is clear: {k['loss']}"
    assert abs(k["back"][0]) < 0.01 and abs(k["back"][1]) < 0.5, f"back at the original position: {k['back']}"
    assert r["walled"]["loss"] == 0 and r["walled"]["hits"] >= 8 and r["walled"]["dug"] == 0, f"a wall stops the beam: {r['walled']}"
    assert r["blockedBy"] >= 8 and r["foeSpared"] < r["blockedBy"], f"the worm in the way is hit first: {r['blockedBy']} / {r['foeSpared']}"
    finish(errors)
