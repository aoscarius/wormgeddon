'use strict';

/**
 * @file worms.js - Worm physics & control
 *
 * Walking, jumping, falling, ninja rope, jet pack and digging tools for the active worm, plus
 * passive physics for every other worm.
 *
 * Depends on: core, collision, combat
 * Globals defined: TOOL_LOCKED, TOOL_ATOMIC, FORCE_*, forceTick, WAND_*, wandTick, STAFF_*, staffTick, staffSlam, staffBreak, BT_*, btShield, btScale, btTick, btFire, btDeflect, NEU_*, neuTick, LS_*, saberTick, IR_*, ironRay, ironTick, HK_*, hulkTick, MIND_ANIM, mindTick, mindLink, mindEnd, THANOS_RADIUS, THANOS_SHARE, SNAP_*, DUST_T, snapTick, dustTick, HYAKU_*, hyakuTick, kameTick, oniTick, protonTick, AXE_*, axeSpot, axeFoot, axeCrush, axeTick, ONI_*, doomBlast, walkStep, physBody, supported, physWorm, toolHurt, sinkWorm, ropePhys, controlWorm
 */

/* Generic grounded/airborne helper for walkers (worms, sheep) */
/**
 * Moves a walker (worm, sheep) horizontally by dx, climbing slopes of up to 5 px per step and
 * stepping down up to 8 px. Returns false if blocked by a wall; sets o.grounded = false when it
 * walks off a ledge.
 */
function walkStep(o, dx) {
  const nx = o.x + dx;
  for (let c = 0; c <= 6; c++) {
    if (!hitC(nx, o.y - c, o.r)) {
      o.x = nx;
      o.y -= c;
      let dn = 0;
      while (dn < 8 && !groundBelow(o.x, o.y, o.r)) {
        o.y += 1;
        dn++;
      }
      if (!groundBelow(o.x, o.y, o.r)) {
        o.grounded = false;
        o.vy = 0;
      }
      return true;
    }
  }
  return false;
}
/** Simple gravity + collision for walkers in the air; lands (grounded, vx = 0) on contact with a floor. */
function physBody(o, dt) {
  o.vy += GRAV * dt;
  const c = stepBody(o, dt);
  if (c && c.n[1] < -0.4 && o.vy > -40) {
    o.grounded = groundBelow(o.x, o.y, o.r);
    if (o.grounded) {
      o.vx = 0;
      o.vy = 0;
    }
  }
  return c;
}

/* ===== Worms ===== */
/**
 * Physics of one worm for one tick: sliding after knockback, falling, fall damage, parachute,
 * drowning and leaving the map sideways. Used for every worm; the active worm's own walking is
 * layered on top in controlWorm().
 * @param {boolean} active true for the worm being controlled (jet pack counts as no-fall-damage)
 */
/**
 * True when a worm is held up by the terrain: ground under its feet (groundBelow) or any solid
 * contact one pixel below its collision circle. The second test catches spikes and diagonal edges
 * that the circle touches but the three foot samples miss, which used to leave a worm "falling"
 * with zero velocity for ever.
 */
function supported(w) {
  return groundBelow(w.x, w.y, w.r) || hitC(w.x, w.y + 1, w.r);
}

function physWorm(w, dt, active) {
  if (w.zap > 0) {
    // Avada Kedavra: frozen inside the bubble until the curse takes it
    w.vx = w.vy = 0;
    return;
  }
  if (w.held) {
    // choked by the Force: suspended in the air (forceTick moves it)
    w.vx = w.vy = 0;
    return;
  }
  if (w.rope) return ropePhys(w, dt, active);
  if (w.grounded) {
    if (!supported(w)) {
      w.grounded = false;
    } else if (Math.abs(w.vx) > 4) {
      walkStep(w, w.vx * dt);
      w.vx *= 0.9;
      if (hitC(w.x, w.y, w.r)) {
        const f = findFree(w.x, w.y - 1, w.r, 12);
        if (f) {
          w.x = f[0];
          w.y = f[1];
        }
      }
    } else w.vx = 0;
  }
  if (!w.grounded) {
    const jet = w.jet && active;
    w.vy += GRAV * dt;
    if (w.chute && w.vy > 70) w.vy = 70;
    if (w.chute && w.vx) w.vx *= 0.995;
    const c = stepBody(w, dt);
    if (c && w.fly) {
      // flung by the Force: the crash into the terrain hurts on top of the usual fall damage
      w.fly = 0;
      hurt(w, FORCE_IMPACT, { noEnd: true });
      emit({ e: 'choke', x: w.x, y: w.y, hit: 1 });
    }
    if (c) {
      if (c.n[1] < -0.4) {
        if (c.speed > FALLV && !w.chute && !jet) {
          const dmg = Math.min(60, Math.round((c.speed - FALLV) / 7));
          hurt(w, dmg, { noEnd: false });
        }
        w.chute = false;
        if (w.vy > -90 || Math.abs(w.vy) < 110) {
          w.vx *= 0.4;
          w.vy = 0;
          w.grounded = supported(w);
        }
      } else if (c.speed > FALLV * 1.3) hurt(w, Math.round((c.speed - FALLV * 1.3) / 10));
    }
  }
  // Settle watchdog: a worm that is not grounded but is barely moving and has ground under it is
  // standing; one that has not made progress for 1.2 s (wedged in a crevice) is freed and grounded.
  if (!w.grounded && !w.rope && !w.jet && !w.tool && !w.dead) {
    if (supported(w) && Math.hypot(w.vx, w.vy) < 25) {
      w.grounded = true;
      w.vx = w.vy = 0;
    }
    w.wt = (w.wt || 0) + dt;
    if (w.wt >= 0.4) {
      const moved = Math.hypot(w.x - (w.wx === undefined ? w.x : w.wx), w.y - (w.wy || w.y));
      w.stuckN = moved < 1.5 ? (w.stuckN || 0) + 1 : 0;
      w.wx = w.x;
      w.wy = w.y;
      w.wt = 0;
      if (w.stuckN >= 3) {
        const f = findFree(w.x, w.y - 2, w.r, 30);
        if (f) {
          w.x = f[0];
          w.y = f[1];
        }
        w.grounded = true;
        w.vx = w.vy = 0;
        w.stuckN = 0;
      }
    }
  } else {
    w.stuckN = 0;
    w.wt = 0;
  }
  // Water and map edges: both kill the worm with a splash, a log line and a banner message.
  if (!w.sunk && w.y + w.r > G.waterY + 6) sinkWorm(w, '{0} drowned');
  else if (!w.sunk && !w.dead && (w.x < -40 || w.x > T.w + 40)) sinkWorm(w, '{0} fell off the map');
}
/**
 * Removes a worm that fell into the water or off the side of the map: splash at the nearest
 * point of the shore (clamped to the map so it is on screen), sound, log line and the usual
 * "died" banner, and the active worm's turn ends.
 * @param {string} text English log key with {0} = worm name
 */
function sinkWorm(w, text) {
  if (w.clone) {
    clonePoof(w);
    return;
  }
  w.sunk = true;
  w.hp = 0;
  w.dead = true;
  w.rope = null;
  w.jet = null;
  w.tool = null;
  emit({ e: 'splash', x: clamp(w.x, 4, T.w - 4), y: G.waterY });
  emit({ e: 'log', t: text, a: [w.name], c: teamOf(w).color });
  emit({ e: 'msg', t: '{0} ({1}) died', a: [w.name, teamOf(w).name] });
  if (w.id === G.active && G.phase !== 'over') toSettle();
}
/** Pendulum physics for the ninja rope: gravity + swing input, then the worm is kept within the rope length. */
function ropePhys(w, dt, active) {
  const R = w.rope;
  w.grounded = false;
  w.vy += GRAV * dt;
  if (active && curInp) {
    if (curInp.l) {
      w.vx -= 330 * dt;
      w.face = -1;
    }
    if (curInp.r) {
      w.vx += 330 * dt;
      w.face = 1;
    }
    if (curInp.u) R.len = Math.max(24, R.len - 110 * dt);
    if (curInp.d) R.len = Math.min(320, R.len + 110 * dt);
  }
  w.vx *= 0.9985;
  stepBody(w, dt);
  let dx = w.x - R.ax,
    dy = w.y - R.ay,
    d = Math.hypot(dx, dy);
  if (d > R.len) {
    dx /= d;
    dy /= d;
    w.x = R.ax + dx * R.len;
    w.y = R.ay + dy * R.len;
    const vr = w.vx * dx + w.vy * dy;
    if (vr > 0) {
      w.vx -= vr * dx;
      w.vy -= vr * dy;
    }
  }
  if (w.y + w.r > G.waterY + 6) {
    w.rope = null;
  }
}
/**
 * Blowtorch / drill: every 0.25 s the other worms touching the tool's head (centre cx, cy, `reach` px) take
 * `dmg` damage and are shoved a little along `push` (-1, 0, 1). Damage never ends the user's turn.
 */
function toolHurt(w, tl, dt, cx, cy, reach, dmg, push) {
  tl.hc = (tl.hc || 0) - dt;
  if (tl.hc > 0) return;
  tl.hc = 0.25;
  for (const o of G.worms) {
    if (o.dead || o === w || Math.hypot(o.x - cx, o.y - cy) > reach) continue;
    hurt(o, dmg, { noEnd: true });
    o.vx += push * 70;
    o.grounded = false;
    o.vy = Math.min(o.vy, -40);
  }
}
/** Tools the player cannot stop with Space (they run their course), and those that must also outlast the turn clock. */
const TOOL_LOCKED = { kami: 1, hyaku: 1, oni: 1, kame: 1, proton: 1, axe: 1, snap: 1, staff: 1, wand: 1, force: 1, bt: 1, neu: 1, mind: 1, saber: 1, iron: 1, hulk: 1 };
const TOOL_ATOMIC = { hyaku: 1, oni: 1, kame: 1, proton: 1, axe: 1, snap: 1, staff: 1, wand: 1, force: 1, bt: 1, neu: 1, mind: 1, saber: 1, iron: 1, hulk: 1 };
/**
 * Hokuto Hyakuretsu Ken: reach of the barrage (px), its length and punch rate (s), damage per punch, dash speed (px/s),
 * how far past the victim the attacker ends (px), the dash when nobody was hit, the time between the last blow and the
 * victim's death (s), the lethal blast radius and how long the attacker stands after the voice line.
 */
const HYAKU_REACH = 34,
  HYAKU_TIME = 1.4,
  HYAKU_RATE = 0.07,
  HYAKU_DMG = 2,
  HYAKU_SPEED = 460,
  HYAKU_SAFE = 90,
  HYAKU_NOVIC = 120,
  HYAKU_FUSE = 6,
  HYAKU_BLAST = 48,
  HYAKU_SAY = 0.7,
  HYAKU_SWELL = 4.6;
/**
 * One tick of the Hokuto Hyakuretsu Ken. Phases (tl.ph, shown to guests as tl.p): 0 = gatling punches on the worm
 * right in front (picked on the first tick), 1 = dash past it to a safe distance (the victim is marked: `doom`),
 * 2 = the voice line. The tool ends by setting tl.t = 0.
 */
function hyakuTick(w, tl, dt) {
  tl.age = (tl.age || 0) + dt;
  if (tl.ph === undefined) {
    tl.ph = 0;
    tl.p = 0;
    tl.c = 0;
    tl.vic = null;
    let best = HYAKU_REACH + 1;
    emit({ e: 'snd', s: 'ata' });
    for (const o of G.worms) {
      const rx = (o.x - w.x) * w.face;
      if (o.dead || o === w || Math.abs(o.y - w.y) > 18 || rx < -4 || rx > HYAKU_REACH) continue;
      if (rx < best) {
        best = rx;
        tl.vic = o.id;
      }
    }
  }
  const vic = tl.vic == null ? null : wById(tl.vic),
    live = vic && !vic.dead;
  if (tl.ph === 0) {
    physWorm(w, dt, false);
    tl.c += dt;
    while (tl.c >= HYAKU_RATE) {
      tl.c -= HYAKU_RATE;
      emit({ e: 'punch', x: w.x + w.face * rnd(10, 20), y: w.y - 2 + rnd(-7, 7), k: 'hyaku', f: w.face });
      if (live) hurt(vic, HYAKU_DMG, { src: w.id, noEnd: true });
    }
    if (live) vic.vx = 0;
    if (tl.age >= HYAKU_TIME) {
      tl.ph = 1;
      tl.p = 1;
      tl.d = Math.max(live ? (vic.x - w.x) * w.face + HYAKU_SAFE : HYAKU_NOVIC, 40);
      if (live) {
        vic.doom = HYAKU_FUSE;
        vic.doomBy = w.id;
      }
    }
  } else if (tl.ph === 1) {
    const step = Math.min(tl.d, HYAKU_SPEED * dt);
    let ok = true;
    if (w.grounded) {
      w.vx = 0;
      ok = walkStep(w, w.face * step);
    } else w.vx = w.face * HYAKU_SPEED;
    physWorm(w, dt, true);
    tl.d -= step;
    emit({ e: 'trail', x: w.x, y: w.y, k: 'smoke', q: 1 });
    if (tl.d <= 0.5 || !ok) {
      tl.ph = 2;
      tl.p = 2;
      tl.age = 0;
      w.vx = 0;
      // the voice line is for a worm that was really hit: with nobody in front the dash is silent
      if (live) {
        emit({ e: 'snd', s: 'dead' });
        emit({ e: 'say', x: w.x, y: w.y - 24, t: tr('You\'re already dead!') });
      }
    }
  } else {
    physWorm(w, dt, false);
    if (tl.age >= HYAKU_SAY) tl.t = 0;
  }
}
/**
 * Gomu Gomu no Gigant Axe: how long the foot takes to rise (growing from AXE_S0 to full size) and to slam down, how
 * long it stays planted (s), how far ahead of the worm it lands and the radius it crushes (px), how high above the
 * ground it rises.
 */
const AXE_RAISE = 1.1,
  AXE_SLAM = 0.12,
  AXE_HOLD = 0.6,
  AXE_DIST = 60,
  AXE_R = 50,
  AXE_H = 170,
  AXE_S0 = 0.12;
/** Where the Gigant Axe lands for worm `w`: AXE_DIST px ahead of it, on the ground there. Host and guests agree. */
function axeSpot(w) {
  const x = clamp(w.x + w.face * AXE_DIST, 4, T.w - 4);
  const startY = Math.max(0, Math.floor(w.y) - 40);
  for (let y = startY; y < T.h; y++) { if (solid(x, y)) return { x, y }; }
  return { x, y: T.h - 1 };
}
/**
 * The giant foot for tool progress `p` (0..1 = rising and growing, 1..2 = slamming straight down, 2 = planted):
 * where its sole is, its scale (1 = as wide as the crush zone) and the landing spot.
 */
function axeFoot(w, p) {
  const s = axeSpot(w);
  const apexY = Math.min(w.y - AXE_H, s.y - AXE_H);

  if (p < 1) {
    const k = clamp(p, 0, 1);
    const e = k * k * (3 - 2 * k);
    return {
      x: w.x + w.face * (6 + (AXE_DIST - 6) * e),
      y: w.y - 10 + (apexY - (w.y - 10)) * e,
      sc: AXE_S0 + (1 - AXE_S0) * e,
      ix: s.x,
      iy: s.y,
    };
  }

  const q = clamp(p - 1, 0, 1);
  return {
    x: s.x,
    y: apexY + (s.y - apexY) * q,
    sc: 1,
    ix: s.x,
    iy: s.y,
  };
}
/**
 * The foot lands: every worm within AXE_R of the impact (but the attacker) is flattened and dies on the spot, mines
 * and oil drums are destroyed (they go off), crates are destroyed, the ground is dented, the screen shakes.
 */
function axeCrush(w) {
  const s = axeSpot(w),
    cx = s.x,
    cy = s.y - 8;
  emit({ e: 'stomp', x: s.x, y: s.y, r: AXE_R });
  emit({ e: 'cv', x: s.x, y: s.y, r: AXE_R * 0.7, s: 0 });
  emit({ e: 'quake', t: 0.7 });
  for (const o of G.worms) {
    if (o.dead || o === w || Math.hypot(o.x - cx, o.y - cy) > AXE_R + o.r) continue;
    emit({ e: 'flat', x: o.x, y: o.y, t: o.team });
    o.pend = (o.pend || 0) + Math.max(0, o.hp);
    o.hp = 0;
  }
  for (const q of [...G.projs]) if (q.t === 'mine' && !q.dead && Math.hypot(q.x - cx, q.y - cy) <= AXE_R + q.r) detonate(q);
  for (const o of G.objs) {
    if (o.kill || Math.hypot(o.x - cx, o.y - cy) > AXE_R + (o.r || 7)) continue;
    if (o.k === 'drum') o.lit = o.lit > 0 ? Math.min(o.lit, 0.05) : 0.05;
    else o.kill = true;
  }
  processDeaths();
}
/**
 * One tick of the Gigant Axe. tl.p is the progress sent to guests (see axeFoot): 0..1 the foot rises and grows
 * (AXE_RAISE s), 1..2 it slams down (AXE_SLAM s) and crushes on arrival, 2 it stays planted (AXE_HOLD s). The worm
 * itself stands still; the tool ends by setting tl.t = 0.
 */
function axeTick(w, tl, dt) {
  tl.age = (tl.age || 0) + dt;
  physWorm(w, dt, false);
  if (tl.ph === undefined) {
    tl.ph = 0;
    tl.p = 0;
    emit({ e: 'snd', s: 'gigant' });
  }
  if (tl.ph === 0) {
    tl.p = +Math.min(1, tl.age / AXE_RAISE).toFixed(2);
    if (tl.age >= AXE_RAISE) {
      tl.ph = 1;
      tl.age = 0;
    }
  } else if (tl.ph === 1) {
    tl.p = +(1 + Math.min(1, tl.age / AXE_SLAM)).toFixed(2);
    if (tl.age >= AXE_SLAM) {
      tl.ph = 2;
      tl.age = 0;
      tl.p = 2;
      axeCrush(w);
    }
  } else if (tl.age >= AXE_HOLD) tl.t = 0;
}
/** The caster of a Proton Stream holds still (rifle raised) until the streams are gone; then the tool ends. */
function protonTick(w, tl, dt) {
  physWorm(w, dt, false);
  if (!G.projs.some(p => p.t === 'proton' && !p.dead && p.ow === w.id)) tl.t = 0;
}
/**
 * Oni Giri: charge time (s), dash speed (px/s), how far ahead a worm counts as "in front" (px), how far past the last
 * worm the dash ends, the dash when nobody is in front, the slicing damage and how long the swords stay out afterwards.
 */
const ONI_CHARGE = 0.9,
  ONI_SPEED = 640,
  ONI_REACH = 260,
  ONI_SAFE = 60,
  ONI_NOVIC = 150,
  ONI_DMG = 38,
  ONI_SHEATH = 0.5;
/**
 * One tick of the Oni Giri. Phases (tl.ph, shown to guests as tl.p): 0 = three swords drawn, the worm gathers itself;
 * 1 = dash straight ahead through the worms on its level (each is sliced on the very tick the attacker passes through
 * it, once); 2 = swords lowered. The tool ends by setting tl.t = 0.
 */
function oniTick(w, tl, dt) {
  tl.age = (tl.age || 0) + dt;
  if (tl.ph === undefined) {
    tl.ph = 0;
    tl.p = 0;
    tl.cut = new Set();
    // emit({ e: 'snd', s: 'draw' });
    emit({ e: 'snd', s: 'oni' });
  }
  if (tl.ph === 0) {
    physWorm(w, dt, false);
    if (tl.age >= ONI_CHARGE) {
      let far = 0;
      for (const o of G.worms) {
        const rx = (o.x - w.x) * w.face;
        if (!o.dead && o !== w && Math.abs(o.y - w.y) <= 16 && rx > 0 && rx <= ONI_REACH) far = Math.max(far, rx);
      }
      tl.d = far ? far + ONI_SAFE : ONI_NOVIC;
      tl.ph = 1;
      tl.p = 1;
      // emit({ e: 'snd', s: 'swoosh' });
    }
    } else if (tl.ph === 1) {
    const x0 = w.x,
      step = Math.min(tl.d, ONI_SPEED * dt);
    let ok = true,
      moved = step;
    if (w.grounded) {
      w.vx = 0;
      moved = 0;
      while (moved < step) {
        const part = Math.min(3, step - moved);
        if (!walkStep(w, w.face * part)) {
          ok = false;
          break;
        }
        moved += part;
      }
    } else w.vx = w.face * ONI_SPEED;
    physWorm(w, dt, true);
    tl.d -= step;
    for (const o of G.worms) {
      if (o.dead || o === w || tl.cut.has(o.id) || Math.abs(o.y - w.y) > 16) continue;
      if (((o.x - x0) * (o.x - w.x) <= 0 && (o.x - x0) * w.face > -7) || Math.abs(o.x - w.x) < 7) {
        tl.cut.add(o.id);
        hurt(o, ONI_DMG, { src: w.id, noEnd: true });
        emit({ e: 'slash', x: o.x, y: o.y - 2, f: w.face });
        o.vx += w.face * 140;
        o.vy -= 90;
        o.grounded = false;
      }
    }
    if (tl.d <= 0.5 || !ok) {
      tl.ph = 2;
      tl.p = 2;
      tl.age = 0;
      w.vx = 0;
    }
  } else {
    physWorm(w, dt, false);
    if (tl.age >= ONI_SHEATH) tl.t = 0;
  }
}
/**
 * One tick of the Kamehameha charge: the worm stands still while the energy ball grows (tl.p = 0..1, shown to guests);
 * when the charge is full the beam is released along the aim at that moment and the tool ends.
 */
function kameTick(w, tl, dt) {
  if (tl.age === undefined) {
    tl.age = 0;
    // emit({ e: 'snd', s: 'charge' });
  }
  tl.age += dt;
  tl.p = +Math.min(1, tl.age / KAME_CHARGE).toFixed(2);
  physWorm(w, dt, false);
  if (tl.age >= KAME_CHARGE) {
    kameFire(w);
    tl.t = 0;
  }
}
/** The marked worm's time is up: a lethal explosion, and it dies on the spot. */
function doomBlast(o) {
  o.doom = 0;
  emit({ e: 'burst', x: o.x, y: o.y }); // Splatter Mode: the swollen worm bursts
  explode(o.x, o.y, HYAKU_BLAST, 60, 420, { k: 1, noEnd: true, src: o.doomBy });
  if (!o.dead) {
    o.pend = (o.pend || 0) + Math.max(0, o.hp);
    o.hp = 0;
  }
  processDeaths();
}
/**
 * Thanos' Gauntlet: the worm raises the gauntlet and snaps its fingers (tl.p = 0..1 over SNAP_T s, sent to guests). At
 * SNAP_AT s three quarters of the living worms in the level (all teams, at random) start to turn to dust.
 */
const THANOS_RADIUS = Infinity,
  THANOS_SHARE = 3 / 4, // the fraction of the worms in range that turns to dust, picked at random
  SNAP_AT = 5.2,
  SNAP_T = 6.0,
  DUST_T = 3;
function snapTick(w, tl, dt) {
  if (tl.age === undefined) tl.age = 0;
  tl.age += dt;
  tl.p = +Math.min(1, tl.age / SNAP_T).toFixed(2);
  physWorm(w, dt, false);
  if (!tl.done && tl.age >= SNAP_AT) {
    tl.done = true;
    emit({ e: 'snd', s: 'snap' });
    emit({ e: 'flash', c: '#e8d8ff' });
    emit({ e: 'quake', t: 1 });
    emit({ e: 'msg', t: 'Snap!' });
    // three quarters of the worms in range, of every team and picked at random (the caster can be one of them)
    const pool = G.worms.filter(o => !o.dead && !o.clone && !(o.dust > 0) && Math.hypot(o.x - w.x, o.y - w.y) <= THANOS_RADIUS);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    for (const o of pool.slice(0, Math.max(1, Math.round(pool.length * THANOS_SHARE)))) {
      o.dust = DUST_T;
      o.dustP = 0;
    }
  }
  if (tl.age >= SNAP_T) tl.t = 0;
}
/**
 * Matrix "Bullet Time": the worm puts on its sunglasses and bends backwards (tl.p = 0..1 over BT_ANIM s, sent to guests),
 * then G.bt = {id, t} slows the whole world to BT_SLOW of its speed for BT_TIME s while the caster stays at full speed:
 * enemy worms, projectiles, fires and crates are slowed (see step), and the caster takes no damage at all (btShield) while
 * hostile projectiles that come close are deflected. With the weapon still selected, holding Fire sends a barrage of
 * high-velocity pistol rounds (btFire): each flies BT_FLY s, freezes in mid-air and, when the effect ends, accelerates back
 * to full speed (the 'btbullet' projectile in projectiles.js).
 */
const BT_TIME = 5,
  BT_SLOW = 0.08,
  BT_ANIM = 0.9,
  BT_RATE = 0.07, // s between two rounds
  BT_SPEED = 1500, // px/s
  BT_FLY = 0.16, // s of flight before a round freezes
  BT_DMG = 9,
  BT_GUARD = 26; // px: hostile projectiles closer than this to the caster are deflected
/** True while the worm is inside its own Bullet Time (it cannot be hurt). */
function btShield(w) {
  return !!(G.bt && G.bt.t > 0 && G.bt.id === w.id);
}
/** The speed of the world for things that are not the caster's rounds: BT_SLOW during Bullet Time, else 1. */
function btScale() {
  return G.bt && G.bt.t > 0 ? BT_SLOW : 1;
}
function btTick(w, tl, dt) {
  if (tl.age === undefined) tl.age = 0;
  tl.age += dt;
  tl.p = +Math.min(1, tl.age / BT_ANIM).toFixed(2);
  physWorm(w, dt, false);
  if (tl.age >= BT_ANIM) tl.t = 0;
}
/**
 * Men in Black Neuralizer: sunglasses on, device raised (tl.p = 0..1 over NEU_ANIM s, sent to guests); at NEU_FLASH s a
 * full-screen white flash and a camera-flash sound hit the whole map: every living worm except the caster (clones excepted) gets
 * w.conf = 1 ("confused") and G.confTurns = NEU_TURNS; the turn ends right after the animation. In startTurn (match.js) a
 * confused worm begins its turn with conf 2 and a random inversion of its movement and/or aim in G.confInv (applied in step.js);
 * after NEU_TURNS turns everybody is back to normal.
 */
const NEU_ANIM = 1.5,
  NEU_FLASH = 0.95,
  NEU_TURNS = 2; // turns (of anyone) that follow the flash during which the other worms stay confused
function neuTick(w, tl, dt) {
  if (tl.age === undefined) tl.age = 0;
  tl.age += dt;
  tl.p = +Math.min(1, tl.age / NEU_ANIM).toFixed(2);
  physWorm(w, dt, false);
  if (!tl.fl && tl.age >= NEU_FLASH) {
    tl.fl = 1;
    emit({ e: 'snd', s: 'neuralizer' });
    emit({ e: 'flash', c: '#ffffff', a: 2.2 });
    emit({ e: 'msg', t: 'Confused!' });
    for (const o of G.worms) if (!o.dead && !o.clone && o !== w) o.conf = 1; // the caster is spared
    G.confTurns = NEU_TURNS;
  }
  if (tl.age >= NEU_ANIM) tl.t = 0;
}
/**
 * Mind Transfer Jutsu: the caster's spirit travels to the target (tl.p = 0..1 over MIND_ANIM s, tl.lv = target id + 1, both sent
 * to guests). mindLink() then makes the target the active worm and moves it to the caster's team (w.team) for the rest of the
 * turn, so input, ammo, HUD and the camera all follow without special cases; G.mind = {id, home, to} remembers the original
 * team (also sent to guests) and mindEnd() hands the worm back at the start of the next turn.
 */
const MIND_ANIM = 1.3;
function mindTick(w, tl, dt) {
  if (tl.age === undefined) tl.age = 0;
  tl.age += dt;
  tl.p = +Math.min(1, tl.age / MIND_ANIM).toFixed(2);
  physWorm(w, dt, false);
  if (tl.age >= MIND_ANIM) tl.t = 0;
}
function mindLink(w, tw) {
  if (!tw || tw.dead) {
    emit({ e: 'msg', t: 'Connection lost' });
    return;
  }
  G.mind = { id: tw.id, home: tw.team, to: w.team };
  tw.team = w.team;
  tw.tool = null;
  tw.jet = null;
  tw.rope = null;
  G.active = tw.id;
  G.fired = false;
  G.weapon = { id: 'bazooka', fuse: 3, pw: 0, ch: false, shots: 0, ang: 0, tx: null, ty: null };
  const t = teamOf(tw);
  if (!avail(t, 'bazooka')) G.weapon.id = WLIST.find(d => avail(t, d.id) && !d.noFire).id;
  G.timer = Math.max(G.timer, 15);
  emit({ e: 'flash', c: '#b58cff', a: 0.9 });
  emit({ e: 'msg', t: 'Mind Transfer' });
}
/** Gives the controlled worm back to its own team (start of the next turn, host or guest). */
function mindEnd() {
  const m = G.mind;
  if (!m) return;
  const w = wById(m.id);
  if (w) w.team = m.home;
  G.mind = null;
}
/**
 * Lightsaber duel: the attacker and the adjacent enemy (tl.lv = its id + 1, tl.p = 0..1 over LS_TIME s, sent to guests) draw
 * a blue and a red lightsaber and fight an automated cinematic duel for exactly LS_TIME s: the blades meet at every beat (a
 * 'saberclash' event: sparks and a clash sound) until LS_SPIN, when the attacker spins once round (whoosh) and at LS_STRIKE
 * delivers a lethal strike that kills the target outright (it is also knocked away); then both stow their sabers.
 */
const LS_TIME = 5,
  LS_REACH = 46,
  LS_BEAT = 0.5,
  LS_SPIN = 3.9, // s: the finishing spin starts
  LS_STRIKE = 4.6; // s: the lethal blow lands (the spin has made one full turn)
function saberTick(w, tl, dt) {
  const tw = wById(tl.lv - 1);
  if (tl.age === undefined) tl.age = 0;
  const a0 = tl.age;
  tl.age += dt;
  tl.p = +Math.min(1, tl.age / LS_TIME).toFixed(3);
  physWorm(w, dt, false);
  if (!tw || tw.dead) {
    tl.t = 0;
    return;
  }
  tw.face = -w.face;
  if (tw.grounded && !tl.hit) tw.vx = 0;
  // the blades meet at every beat, from the end of the ignition to the start of the finishing spin
  const k0 = Math.floor(a0 / LS_BEAT),
    k1 = Math.floor(tl.age / LS_BEAT);
  if (k1 > k0 && k1 >= 1 && k1 * LS_BEAT < LS_SPIN) {
    emit({ e: 'saberclash', x: (w.x + tw.x) / 2 + (w.x < tw.x ? 3 : -3), y: (w.y + tw.y) / 2 - 12, k: k1 });
  }
  if (a0 < LS_SPIN && tl.age >= LS_SPIN) emit({ e: 'snd', s: 'whoosh' });
  if (!tl.hit && tl.age >= LS_STRIKE) {
    tl.hit = 1;
    hurt(tw, tw.hp + (tw.pend || 0) + 999, { src: w.id }); // lethal
    tw.vx += w.face * 380;
    tw.vy -= 240;
    tw.grounded = false;
    tw.rope = null;
    emit({ e: 'saberclash', x: tw.x - w.face * 4, y: tw.y - 6, k: 99 });
    emit({ e: 'punch', x: tw.x - w.face * 4, y: tw.y - 6, k: 'bat', f: w.face });
    emit({ e: 'snd', s: 'hurt' });
  }
  if (tl.age >= LS_TIME) {
    tl.t = 0;
    emit({ e: 'snd', s: 'saberoff' });
  }
}
/**
 * Iron Man: the armor assembles piece by piece around the worm (IR_ARMOR s), it rises slowly and straight up IR_LIFT px (IR_RISE s),
 * hovers and raises a hand towards the chosen enemy (tl.lv = its id + 1) charging the repulsor (IR_HOVER s), then fires the laser
 * for IR_BEAM s (tl.p = 0..1 over IR_TIME s is sent to guests). The beam is a real ray (ironRay): it stops at the first thing on
 * its line, another worm or the terrain, so the worm it hits is burned (IR_DMG every IR_TICK s, a 'ironhit' event per tick) and
 * a wall in the way just stops it (sparks, the ground is not dug). At the end the armor comes apart while the worm glides back down to exactly where it stood.
 */
const IR_ARMOR = 2.0,
  IR_RISE = 2.6,
  IR_HOVER = 1.0,
  IR_BEAM = 2.6,
  IR_LAND = 1.6,
  IR_FIRE = IR_ARMOR + IR_RISE + IR_HOVER, // s: the laser starts
  IR_TIME = IR_FIRE + IR_BEAM + IR_LAND,
  IR_LIFT = 95,
  IR_TICK = 0.2,
  IR_DMG = 4,
  IR_HAND = 11; // px from the body centre to the palm
/**
 * The laser's line: from the palm of worm `w` towards `tw`, stopped by the first worm (not `w`) or solid terrain on the way.
 * Returns {x0, y0, x1, y1, who} with who = the worm hit, or null when the terrain stopped it (or nothing did).
 */
function ironRay(w, tw) {
  const ang = Math.atan2(tw.y - 4 - (w.y - 1), tw.x - w.x),
    dx = Math.cos(ang),
    dy = Math.sin(ang),
    x0 = w.x + dx * IR_HAND,
    y0 = w.y - 1 + dy * IR_HAND;
  for (let d = 0; d < 1600; d += 3) {
    const x = x0 + dx * d,
      y = y0 + dy * d;
    if (x < 0 || x > T.w || y > G.waterY + 40) return { x0, y0, x1: x, y1: y, who: null, ang };
    for (const o of G.worms) if (o !== w && !o.dead && Math.hypot(o.x - x, o.y - 2 - y) < 8) return { x0, y0, x1: x, y1: y, who: o, ang };
    if (d > 4 && solid(x, y)) return { x0, y0, x1: x, y1: y, who: null, ang };
  }
  return { x0, y0, x1: x0 + dx * 1600, y1: y0 + dy * 1600, who: null, ang };
}
function ironTick(w, tl, dt) {
  const tw = wById(tl.lv - 1);
  if (tl.age === undefined) {
    tl.age = 0;
    tl.x0 = w.x;
    tl.y0 = w.y;
    tl.top = 0; // the free height above the worm (the armor never flies into the terrain)
    while (tl.top < IR_LIFT && !solid(w.x, tl.y0 - tl.top - 12)) tl.top += 2;
    tl.acc = 0;
    tl.beamEnd = IR_FIRE + IR_BEAM;
  }
  tl.age += dt;
  tl.p = +Math.min(1, tl.age / IR_TIME).toFixed(3);
  const alive = tw && !tw.dead;
  if (alive && tl.age < tl.beamEnd) w.face = tw.x >= w.x ? 1 : -1;
  if (!alive) tl.beamEnd = Math.min(tl.beamEnd, Math.max(tl.age, IR_ARMOR + IR_RISE)); // the target is gone: no beam, land
  // altitude: a slow smooth rise, hover, and the glide back down
  let k;
  if (tl.age < IR_ARMOR) k = 0;
  else if (tl.age < IR_ARMOR + IR_RISE) k = (tl.age - IR_ARMOR) / IR_RISE;
  else if (tl.age < tl.beamEnd) k = 1;
  else k = Math.max(0, 1 - (tl.age - tl.beamEnd) / IR_LAND);
  k = k * k * (3 - 2 * k);
  if (tl.age < IR_TIME) {
    w.vx = w.vy = 0;
    w.grounded = false;
    w.x = tl.x0;
    w.y = tl.y0 - Math.min(IR_LIFT, tl.top) * k + Math.sin(tl.age * 3) * 1.1 * k; // a slight hover bob
  } else {
    // back exactly where it started
    w.x = tl.x0;
    w.y = tl.y0;
    w.vx = w.vy = 0;
    w.grounded = true;
    tl.t = 0;
    return;
  }
  if (alive && tl.age >= IR_FIRE && tl.age < tl.beamEnd) {
    if (!tl.on) {
      tl.on = 1;
      emit({ e: 'snd', s: 'ironlaser' });
    }
    tl.acc += dt;
    while (tl.acc >= IR_TICK) {
      tl.acc -= IR_TICK;
      const r = ironRay(w, tw);
      emit({ e: 'ironhit', x: r.x1, y: r.y1 });
      if (r.who) {
        hurt(r.who, IR_DMG, { src: w.id, noEnd: true });
        if (r.who.hp <= 0) processDeaths();
      }
    }
  }
}
/**
 * Hulk Smash: the worm transforms into the Hulk (HK_MORPH s: shaking, veins, growth, ripping clothes, roar), then, with no
 * control from the player, leaps around for HK_RAGE s: half of the leaps at a random worm, half in a random direction.
 * A landing is not an explosion: it is an earthquake (G.quake, cracks and bounces) plus damage to every worm within HK_QR px
 * that fades with the distance. It then shrinks back (HK_BACK s). tl.p = 0..1 over HK_TIME s is sent to guests. While it
 * lasts the Hulk takes no damage (w.hulk, see hurt and explode).
 */
const HK_MORPH = 2.4,
  HK_RAGE = 9,
  HK_BACK = 0.8,
  HK_TIME = HK_MORPH + HK_RAGE + HK_BACK,
  HK_PAUSE = 0.35,
  HK_QR = 300,
  HK_QMIN = 2,
  HK_QDMG = 12,
  HK_FLY = 0.85; // s of a leap
function hulkTick(w, tl, dt) {
  if (tl.age === undefined) {
    tl.age = 0;
    tl.wait = HK_PAUSE;
    w.hulk = true;
    emit({ e: 'snd', s: 'hulk' });
    emit({ e: 'flash', c: '#7dff5a', a: 0.35 });
  }
  const prev = tl.age;
  tl.age += dt;
  tl.p = +Math.min(1, tl.age / HK_TIME).toFixed(3);
  const at = t => prev < t && tl.age >= t;
  if (at(1.25)) {
    // the clothes tear apart
    emit({ e: 'hulkrip', x: w.x, y: w.y - 4 });
    emit({ e: 'snd', s: 'hulkrip' });
  }
  if (at(1.9)) {
    // the roar
    emit({ e: 'hulkroar', x: w.x, y: w.y - 4 });
    emit({ e: 'snd', s: 'hulkroar' });
    emit({ e: 'flash', c: '#7dff5a', a: 0.6 });
  }
  if (at(HK_TIME - HK_BACK)) {
    emit({ e: 'hulkback', x: w.x, y: w.y - 4 });
    emit({ e: 'snd', s: 'hulkback' });
  }
  physWorm(w, dt, false);
  if (w.dead) return;
  if (tl.age < HK_MORPH) {
    w.vx = 0; // still transforming: no leaping yet
    return;
  }
  if (tl.air && w.grounded) {
    // landed: no blast, the whole level shakes and everybody takes some damage that fades with the distance
    tl.air = 0;
    tl.wait = HK_PAUSE;
    w.vx = 0;
    emit({ e: 'hulksmash', x: w.x, y: w.y + 6 });
    emit({ e: 'snd', s: 'hulksmash' });
    emit({ e: 'quake', t: 1 });
    emit({ e: 'cv', x: w.x, y: w.y + 7, r: 12, s: 0 });
    G.quake = Math.max(G.quake || 0, 1.1);
    for (const o of G.worms) {
      if (o === w || o.dead) continue;
      const d = Math.hypot(o.x - w.x, o.y - w.y);
      if (d > HK_QR) continue;
      hurt(o, Math.round(HK_QMIN + HK_QDMG * (1 - d / HK_QR)), { noEnd: true, src: w.id });
      if (o.grounded) {
        o.grounded = false;
        o.vy = -rnd(120, 200);
        o.vx += (o.x >= w.x ? 1 : -1) * rnd(30, 90) * (1 - d / HK_QR);
      }
    }
    processDeaths();
  } else if (!tl.air && w.grounded) {
    if (tl.age >= HK_TIME) {
      tl.t = 0;
      return;
    }
    if (tl.age >= HK_TIME - HK_BACK) return; // shrinking back, no more leaps
    tl.wait -= dt;
    if (tl.wait <= 0) {
      let dx = 0,
        dy = 0;
      const others = G.worms.filter(o => o !== w && !o.dead && !o.clone && o.y < G.waterY);
      if (others.length && Math.random() < 0.5) {
        // aimed at a random worm...
        const t = others[rndi(0, others.length - 1)];
        dx = t.x - w.x;
        dy = t.y - w.y;
      } else {
        // ...or just somewhere: any direction, as long as it lands on the ground inside the level
        for (let i = 0; i < 6; i++) {
          const d = (Math.random() < 0.5 ? -1 : 1) * rnd(150, 420),
            x = w.x + d,
            sy = x > 40 && x < T.w - 40 ? surfaceAt(x) : null;
          if (sy != null) {
            dx = d;
            dy = sy - w.y;
            break;
          }
        }
        if (!dx) dx = (w.x < T.w / 2 ? 1 : -1) * rnd(100, 200);
      }
      dx = clamp(dx, 30 - w.x, T.w - 30 - w.x); // never out of the level
      w.face = dx >= 0 ? 1 : -1;
      // the real flight time for the launch speed (which is clamped), so that it lands on the spot and does not overshoot
      w.vy = clamp((dy - 0.5 * GRAV * HK_FLY * HK_FLY) / HK_FLY, -900, -380);
      const ft = (-w.vy + Math.sqrt(Math.max(0, w.vy * w.vy + 2 * GRAV * dy))) / GRAV;
      w.vx = clamp(dx / Math.max(0.3, ft), -620, 620);
      w.grounded = false;
      tl.air = 1;
      emit({ e: 'snd', s: 'hulkjump' });
    }
  }
  if (tl.age >= HK_TIME + 3) tl.t = 0; // safety: never stay stuck in the air
}
/** Fire held while Bullet Time runs: one more high-velocity round every BT_RATE s. */
function btFire(w, dt) {
  const b = G.bt;
  b.cd = (b.cd || 0) - dt;
  if (b.cd > 0) return;
  b.cd = BT_RATE;
  const [dx, dy] = aimDir(w),
    a = Math.atan2(dy, dx) + (Math.random() - 0.5) * 0.03;
  spawnProj('btbullet', w.x + Math.cos(a) * 10, w.y - 2 + Math.sin(a) * 10, Math.cos(a) * BT_SPEED, Math.sin(a) * BT_SPEED, w, { fl: 0 });
  emit({ e: 'snd', s: 'shot', q: 1 });
}
/** A hostile projectile that gets within BT_GUARD px of the caster is turned back, now fighting for the caster. */
function btDeflect(p) {
  const b = G.bt,
    w = b && b.t > 0 ? wById(b.id) : null;
  if (!w || w.dead || p.ow === w.id || PTYPES[p.t].bt || p.defl) return;
  const dx = p.x - w.x,
    dy = p.y - (w.y - 2),
    d = Math.hypot(dx, dy);
  if (d > BT_GUARD) return;
  const sp = Math.max(160, Math.hypot(p.vx, p.vy)),
    ux = d > 0.5 ? dx / d : -p.face;
  p.vx = ux * sp;
  p.vy = (d > 0.5 ? dy / d : -1) * sp;
  p.defl = 1;
  p.ow = w.id;
  p.team = w.team;
  emit({ e: 'btdefl', x: p.x, y: p.y });
}
/**
 * Gandalf's Staff: the worm raises its staff while the track plays (tl.p = 0..1 over STAFF_DELAY + STAFF_SLAM s, sent to
 * guests), slams it down STAFF_DELAY s after the start (set it to the length of its track), and the ground in front
 * of it, within STAFF_R px of the point STAFF_DIST px ahead, collapses completely into the sea.
 */
const STAFF_DELAY = 3.0, // s from the start (and the audio) to the slam
  STAFF_CRACK = 0.9, // s from the slam to the collapse: the ground cracks and shakes first
  STAFF_SLAM = 1.1, // s the slam pose is held
  STAFF_DIST = 90, // px in front of the worm to the centre of the collapsing section
  STAFF_R = 60; // px: half the width of the section (the worm itself stands outside it)
function staffTick(w, tl, dt) {
  if (tl.age === undefined) tl.age = 0;
  tl.age += dt;
  tl.p = +Math.min(1, tl.age / (STAFF_DELAY + STAFF_SLAM)).toFixed(2);
  physWorm(w, dt, false);
  if (!tl.done && tl.age >= STAFF_DELAY) {
    tl.done = true;
    tl.sec = staffSlam(w);
  }
  if (tl.sec && !tl.broke && tl.age >= STAFF_DELAY + STAFF_CRACK) {
    tl.broke = true;
    staffBreak(tl.sec);
  }
  if (tl.age >= STAFF_DELAY + STAFF_SLAM) tl.t = 0;
}
/** The slam: heavy thud and a quake; cracks run through the section (event 'fr') and STAFF_CRACK s later staffBreak() drops it. */
function staffSlam(w) {
  const cx = w.x + w.face * STAFF_DIST,
    sec = { x0: clamp(cx - STAFF_R, 0, T.w - 1), x1: clamp(cx + STAFF_R, 0, T.w - 1) };
  emit({ e: 'snd', s: 'thud' });
  emit({ e: 'quake', t: STAFF_CRACK + 1.6 });
  emit({ e: 'fr', x0: sec.x0, x1: sec.x1, t: STAFF_CRACK });
  return sec;
}
/** The collapse: the whole column, from the top of the level down to the sea bed, is cut away. */
function staffBreak({ x0, x1 }) {
  emit({ e: 'rc', x0, y0: 0, x1, y1: T.h - 1 });
  // everything that stood on it has lost its ground
  for (const o of G.worms)
    if (!o.dead && o.x >= x0 - o.r && o.x <= x1 + o.r) {
      o.grounded = false;
      o.rope = null;
    }
  for (const o of G.objs) if (o.x >= x0 && o.x <= x1) o.landed = false;
}
/**
 * Force Choke: the caster raises an arm (tl.p = 0..1 over FORCE_CHOKE + FORCE_AFTER s, sent to guests) and the target
 * (tl.tw) is lifted FORCE_LIFT px into the air within FORCE_RAISE s and held there, losing FORCE_DMG health every FORCE_TICK s
 * with blood, while the track plays (FORCE_CHOKE = its length). Then it is flung away from the caster at FORCE_SPEED px/s
 * and takes FORCE_IMPACT more damage when it hits the terrain (w.fly, see physWorm).
 */
const FORCE_RANGE = 450,
  FORCE_LIFT = 70,
  FORCE_RAISE = 0.9,
  FORCE_CHOKE = 4.0,
  FORCE_AFTER = 0.6,
  FORCE_TICK = 0.4,
  FORCE_DMG = 3,
  FORCE_SPEED = 900,
  FORCE_IMPACT = 18;
function forceTick(w, tl, dt) {
  if (tl.age === undefined) tl.age = 0;
  tl.age += dt;
  tl.p = +Math.min(1, tl.age / (FORCE_CHOKE + FORCE_AFTER)).toFixed(2);
  physWorm(w, dt, false);
  const t = wById(tl.tw);
  if (!t || t.dead) {
    // the target is gone (killed or drowned): the grip loosens and the track stops
    if (t) t.held = null;
    if (!tl.over) mp3Stop();
    tl.over = true;
    tl.t = 0;
    return;
  }
  if (tl.age < FORCE_CHOKE) {
    if (!t.held) t.held = { y0: t.y, x0: t.x, tick: 0 };
    const k = Math.min(1, tl.age / FORCE_RAISE),
      h = t.held;
    t.x = h.x0;
    t.y = h.y0 - FORCE_LIFT * (1 - (1 - k) * (1 - k));
    t.vx = t.vy = 0;
    t.grounded = false;
    h.tick += dt;
    if (tl.age >= FORCE_RAISE && h.tick >= FORCE_TICK) {
      h.tick -= FORCE_TICK;
      hurt(t, FORCE_DMG, { src: w.id, noEnd: true });
      emit({ e: 'choke', x: t.x, y: t.y });
      if (t.hp <= 0) processDeaths();
    }
  } else if (!tl.done) {
    tl.done = true;
    if (t.held) {
      // let go and fling it away from the caster
      let dx = -w.face, dy = 0;
      const d = Math.hypot(dx, dy) || 1;
      dx /= d;
      dy = Math.min(dy / d, 0) - 0.25;
      const n = Math.hypot(dx, dy);
      t.held = null;
      t.vx = (dx / n) * FORCE_SPEED;
      t.vy = (dy / n) * FORCE_SPEED;
      t.fly = 1;
      t.grounded = false;
      t.rope = null;
      emit({ e: 'snd', s: 'whoosh' });
      emit({ e: 'quake', t: 1 });
    }
  }
  if (tl.age >= FORCE_CHOKE + FORCE_AFTER) tl.t = 0;
}
/**
 * Avada Kedavra: the worm points its wand at the target (tl.tw) while the incantation plays (tl.p = 0..1 over WAND_DELAY +
 * WAND_HOLD s, sent to guests); WAND_DELAY s after the start (the length of sounds/avadakedavra.mp3) the beam leaves the tip.
 */
const WAND_DELAY = 1.5,
  WAND_HOLD = 0.5;
/** Where the wand's tip is: the hand, low on the body, plus WAND_LEN px along the worm's aim (the wand points straight at the target). */
const WAND_LEN = 22;
function wandTip(w) {
  const [dx, dy] = aimDir(w);
  return [w.x + w.face * 7 + dx * WAND_LEN, w.y - 1 + dy * WAND_LEN];
}
function wandTick(w, tl, dt) {
  if (tl.age === undefined) tl.age = 0;
  tl.age += dt;
  tl.p = +Math.min(1, tl.age / (WAND_DELAY + WAND_HOLD)).toFixed(2);
  physWorm(w, dt, false);
  if (!tl.done && tl.age >= WAND_DELAY) {
    tl.done = true;
    const t = wById(tl.tw);
    if (t && !t.dead) avadaFire(w, t);
    else emit({ e: 'avada', x: w.x + w.face * 14, y: w.y - 6, hit: 0 }); // the target is already gone
  }
  if (tl.age >= WAND_DELAY + WAND_HOLD) tl.t = 0;
}
/** A worm turning to dust: its progress (0..1) feeds the drawing; at the end it is dead for certain, without a grave. */
function dustTick(o, dt) {
  o.dust -= dt;
  o.dustP = clamp(1 - o.dust / DUST_T, 0, 1);
  if (o.dust > 0) return;
  o.dust = 0;
  o.dustP = 1;
  o.dusted = true;
  o.pend = (o.pend || 0) + Math.max(0, o.hp);
  o.hp = 0;
  processDeaths();
  // the caster dissolving ends the turn (nobody is left to run the turn clock)
  if (o.id === G.active && (G.phase === 'turn' || G.phase === 'retreat')) toSettle();
}
/**
 * Applies the active player's input to their worm for one tick, in priority order:
 * digging tools / kamikaze, jet pack, rope, then normal walking, jumping and aiming.
 * @param {object} inp input record (l, r, u, d, jump, back, fireP, ...)
 */
function controlWorm(w, inp, dt) {
  // a worm turning to dust cannot do anything any more (but still finishes its snap if it is the caster)
  if (w.dust > 0 && !w.tool) {
    physWorm(w, dt, false);
    return;
  }
  const retreat = G.phase === 'retreat';
  // tools (blowtorch / drill / kamikaze)
  // 1) Tools: blowtorch tunnels along the aim, drill digs down, kamikaze flies along the aim and explodes.
  if (w.tool) {
    const tl = w.tool;
    tl.t -= dt;
    const [dx, dy] = aimDir(w);
    // the Kamehameha keeps the aim chosen before the charge (see kameGeom)
    if (tl.k === 'kame') {
      if (tl.a !== undefined) w.aim = tl.a;
    } else {
      if (inp.u) w.aim = clamp(w.aim - 1.2 * dt, -1.5, 1.5);
      if (inp.d) w.aim = clamp(w.aim + 1.2 * dt, -1.5, 1.5);
    }
    if (tl.k === 'torch') {
      if (tl.dx === undefined) {
        tl.dx = dx; tl.dy = 0;
      }
      const tx = tl.dx, ty = tl.dy;
      tl.c = (tl.c || 0) + dt;
      if (tl.c > 0.04) {
        tl.c = 0;
        emit({ e: 'cv', x: w.x + tx * 11, y: w.y + ty * 11, r: 10, s: 0 });
      }
      // Always straight ahead; gravity keeps working, so a hole in the way makes the worm drop (still moving forward).
      const nx = w.x + tx * 38 * dt;
      if (!hitC(nx, w.y, w.r)) w.x = nx;
      w.grounded = false;
      w.vx = 0;
      physWorm(w, dt, true);
      toolHurt(w, tl, dt, w.x + tx * 12, w.y, 14, 4, tx);
    } else if (tl.k === 'drill') {
      tl.c = (tl.c || 0) + dt;
      if (tl.c > 0.03) {
        tl.c = 0;
        emit({ e: 'cv', x: w.x, y: w.y + 9, r: 10, s: 0 });
      }
      w.grounded = false;
      physWorm(w, dt, true);
      if (w.vy > 70) w.vy = 70;
      toolHurt(w, tl, dt, w.x, w.y + 10, 14, 5, 0);
    } else if (tl.k === 'kami') {
      w.vx = dx * 320;
      w.vy = dy * 320;
      w.grounded = false;
      const c = stepBody(w, dt);
      if (Math.random() < 0.6) emit({ e: 'trail', x: w.x, y: w.y, k: 'fire', q: 1 });
      if (c || tl.t <= 0) {
        w.tool = null;
        explode(w.x, w.y, 42, 50, 380, { k: 1, noEnd: true, src: w.id });
        hurt(w, 25, { noEnd: true });
        w.vx *= 0.2;
        toSettle();
      }
    } else if (tl.k === 'hyaku') hyakuTick(w, tl, dt);
    else if (tl.k === 'kame') kameTick(w, tl, dt);
    else if (tl.k === 'oni') oniTick(w, tl, dt);
    else if (tl.k === 'proton') protonTick(w, tl, dt);
    else if (tl.k === 'axe') axeTick(w, tl, dt);
    else if (tl.k === 'snap') snapTick(w, tl, dt);
    else if (tl.k === 'staff') staffTick(w, tl, dt);
    else if (tl.k === 'wand') wandTick(w, tl, dt);
    else if (tl.k === 'force') forceTick(w, tl, dt);
    else if (tl.k === 'bt') btTick(w, tl, dt);
    else if (tl.k === 'neu') neuTick(w, tl, dt);
    else if (tl.k === 'mind') mindTick(w, tl, dt);
    else if (tl.k === 'saber') saberTick(w, tl, dt);
    else if (tl.k === 'iron') ironTick(w, tl, dt);
    else if (tl.k === 'hulk') hulkTick(w, tl, dt);
    if (inp.fireP && !TOOL_LOCKED[tl.k]) {
      tl.t = 0;
      inp.fireP = 0;
    }
    if (tl.t <= 0 && w.tool) {
      w.tool = null;
      w.hulk = false;
      if (tl.k === 'neu' && G.phase === 'turn') toSettle();
      else if (tl.k === 'mind') mindLink(w, wById(tl.lv - 1));
      else if (G.phase === 'turn' && tl.k !== 'bt') {
        G.phase = 'retreat';
        G.timer = 3;
      }
    }
    return;
  }
  // 2) Jet pack: Up = thrust, Left/Right = sideways, limited fuel.
  if (w.jet) {
    const j = w.jet;
    let thrust = false;
    if (inp.u && j.fuel > 0) {
      w.vy -= 1000 * dt;
      j.fuel -= 24 * dt;
      thrust = true;
    }
    if (inp.l && j.fuel > 0) {
      w.vx -= 650 * dt;
      w.face = -1;
      j.fuel -= 12 * dt;
      thrust = true;
    }
    if (inp.r && j.fuse !== 1 && j.fuel > 0) {
      w.vx += 650 * dt;
      w.face = 1;
      j.fuel -= 12 * dt;
      thrust = true;
    }
    w.vx = clamp(w.vx, -230, 230);
    w.vy = Math.max(w.vy, -230);
    w.grounded = false;
    j.on = thrust;
    if (thrust && Math.random() < 0.7)
      emit({ e: 'trail', x: w.x - 0, y: w.y + 7, k: 'fire', q: 1 });
    physWorm(w, dt, true);
    if (inp.fireP || j.fuel <= 0) {
      w.jet = null;
      inp.fireP = 0;
    }
    // Jump / back-flip do nothing in flight; drop them so they do not fire after landing.
    inp.jump = 0;
    inp.back = 0;
    return;
  }
  // 3) Ninja rope: Enter/Backspace lets go.
  if (w.rope) {
    if (inp.u === undefined) {
    }
    if (inp.jump) {
      w.rope = null;
      w.vy -= 80;
      inp.jump = 0;
    } else if (inp.back) {
      w.rope = null;
      inp.back = 0;
    }
    physWorm(w, dt, true);
    return;
  }
  // regular walking & aiming
  if (inp.u) w.aim = clamp(w.aim - 1.5 * dt, -1.5, 1.5);
  if (inp.d) w.aim = clamp(w.aim + 1.5 * dt, -1.5, 1.5);
  const charging = G.weapon.ch;
  if (w.grounded && !charging) {
    if (inp.l) {
      w.face = -1;
      walkStep(w, -52 * dt);
    } else if (inp.r) {
      w.face = 1;
      walkStep(w, 52 * dt);
    }
    if (inp.jump) {
      w.grounded = false;
      w.vy = -285;
      w.vx = w.face * 92;
      inp.jump = 0;
      emit({ e: 'snd', s: 'jump', q: 1 });
    } else if (inp.back) {
      w.grounded = false;
      w.vy = -400;
      w.vx = -w.face * 36;
      inp.back = 0;
      emit({ e: 'snd', s: 'jump', q: 1 });
    }
  }
  inp.jump = 0;
  inp.back = 0;
  physWorm(w, dt, true);
}
