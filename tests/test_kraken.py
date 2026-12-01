"""Release the Kraken: a Kraken surfaces (earthquake + roar), its tentacles grab 4 to 5 random worms (they are held and lifted),
then hurl each of them away with a high impulse in a random direction; the worms it did not pick are left alone."""
from common import game_page, finish, BASE
from arena import ARENA_JS

JS = ARENA_JS + """
const run = ([base]) => {
  const w = window.__wh, out = {};
  w.newGame(Object.assign({seed: 'kraken', worms: 3}, base), [{name:'A',ctrl:'local'},{name:'B',ctrl:'local'}, {name:'C',ctrl:'local'}]);
  const g = w.G;
  for (let i = 0; i < 30; i++) w.stepOnce(1/60);
  arena(700);
  const a = g.worms.find(x => x.id === g.active);
  g.worms.forEach((o, i) => stand(o, 120 + 110 * i));
  g.teams[a.team].ammo.kraken = 1;
  for (let i = 0; i < 10; i++) w.stepOnce(1/60);
  const start = new Map(g.worms.map(o => [o.id, [o.x, o.y]]));
  g.weapon.id = 'kraken';
  const evs = [], old = window.emit; window.emit = e => { evs.push(e.e + (e.s ? ':' + e.s : '')); return old(e); };
  LOCAL.fireP = 1; w.stepOnce(1/60); LOCAL.fireP = 0;
  window.emit = old;
  const k = g.kraken;
  out.arms = k ? k.arms.length : 0; out.ev = evs.includes('kraken') && evs.includes('snd:kraken');
  out.fxq = FX.quake > 4;
  const ids = k ? k.arms.map(r => r.id) : [];
  out.distinct = new Set(ids).size === ids.length;
  let held = 0, heldAt = null, maxV = [], released = null;
  for (let i = 0; i < 60 * 8 && g.kraken; i++) {
    w.stepOnce(1/60);
    const t = g.kraken ? g.kraken.t : 99;
    const h = ids.filter(id => g.worms.find(o => o.id === id).held).length;
    if (heldAt === null && h > 0) heldAt = t;
    held = Math.max(held, h);
    if (released === null && t > KR_THROW + 0.05) {
      released = ids.map(id => { const o = g.worms.find(x => x.id === id); return [Math.hypot(o.vx, o.vy), !!o.held, o.vy]; });
    }
  }
  out.held = held; out.heldAt = heldAt; out.released = released;
  out.ended = !g.kraken; out.noHeld = g.worms.every(o => !o.held);
  for (let i = 0; i < 60 * 2; i++) w.stepOnce(1/60);
  out.moved = ids.map(id => { const o = g.worms.find(x => x.id === id), s0 = start.get(id); return o.dead ? 9999 : Math.hypot(o.x - s0[0], o.y - s0[1]); });
  out.others = g.worms.filter(o => !ids.includes(o.id)).map(o => { const s0 = start.get(o.id); return o.dead ? 9999 : Math.hypot(o.x - s0[0], o.y - s0[1]); });
  out.consts = {grab: KR_GRAB, thr: KR_THROW};
  return out;
};
"""

with game_page(viewport={"width": 1100, "height": 700}) as (pg, errors):
    r = pg.evaluate("([b]) => {" + JS + "return run([b]); }", [BASE])
    print(r)
    assert r["arms"] in (4, 5) and r["distinct"], f"4 to 5 different victims: {r['arms']}"
    assert r["ev"] and r["fxq"], "kraken event, roar sound and earthquake"
    assert r["held"] == r["arms"], f"every victim is grabbed: {r['held']}"
    assert abs(r["heldAt"] - r["consts"]["grab"]) < 0.1, "the tentacles close after the reach"
    assert all(v[0] > 700 and not v[1] and v[2] < 0 for v in r["released"]), f"hurled with a high impulse: {r['released']}"
    assert r["ended"] and r["noHeld"], "the Kraken sinks and nobody stays held"
    assert all(m > 60 for m in r["moved"]), f"the victims are thrown away: {r['moved']}"
    assert all(m < 15 for m in r["others"]), f"the others are left alone: {r['others']}"
    finish(errors)
