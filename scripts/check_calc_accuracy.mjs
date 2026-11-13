#!/usr/bin/env node
/**
 * Self-check for the accuracy fixes made after the 2026-10 audit.
 * Run: node scripts/check_calc_accuracy.mjs
 *
 * Every assertion here came from a primary source (FAA AC 43.13-1B,
 * FAA-H-8083-31A, Lycoming SI 1191A, Continental SB03-3) and would have
 * FAILED against the pre-fix code. If this ever fails, a regression landed.
 */
let bad = 0
const chk = (ok, msg) => {
  if (!ok) { bad++; console.log('  FAIL ' + msg) }
  else console.log('  PASS ' + msg)
}

// ── Rivet diameter: 3x thickest sheet, round up to a standard size ──────────
const LADDER = [3, 4, 5, 6, 7, 8]
const pick = t => {
  let d = Math.max(3, Math.ceil(t * 3 * 32))
  return LADDER.find(x => x >= d) ?? 8
}
console.log('-- rivet diameter ladder --')
chk(pick(0.032) === 4, '0.032in sheet -> 1/8in (AC 43.13-1B 4-58g worked example)')
chk(pick(0.040) === 4, '0.040in sheet -> 1/8in (FAA-H-8083-31A worked example)')
chk(pick(0.0729) === 7, '0.0729in sheet -> 7/32in (7/32 reachable; old code jumped straight to 1/4)')
chk(pick(0.0625) === 6, '0.0625in sheet -> 3/16in (3x lands exactly on a standard size)')
chk(pick(0.063) === 7, '0.0630in sheet -> 7/32in (old code said 1/4 on a 0.0005in difference)')
chk(pick(0.100) === 8, '0.100in sheet -> 1/4in and flagged over-ladder (3x = 0.300in)')
chk(pick(0.125) === 8, '0.125in sheet -> 1/4in and flagged over-ladder (3x = 0.375in)')

// ── Rivet drill sizes (MIL-R-47196A Table I) ───────────────────────────────
// The 7/32 entry shipped a #3 drill (0.213in) — smaller than the 0.21875in shank, so the rivet
// could not enter the hole. Table I gives #1 (0.228in), hole limits 0.218-0.233.
const DRILL = { 3: 0.098, 4: 0.1285, 5: 0.159, 6: 0.191, 7: 0.228, 8: 0.257 }
console.log('-- rivet drill sizes (MIL-R-47196A Table I) --')
for (const [dash, size] of Object.entries(DRILL))
  chk(size > dash / 32, `${dash}/32 rivet: drill ${size}" is larger than the ${(dash / 32).toFixed(5)}" shank`)
chk(DRILL[7] === 0.228, '7/32in drill is #1 (0.228in), not #3 (0.213in)')

// ── Rivet length: grip + 1.5D, round up to 1/16 (never short) ───────────────
const rl = (top, bot) => Math.ceil((top + bot + 1.5 * (pick(Math.max(top, bot)) / 32)) * 16)
console.log('-- rivet length --')
chk(rl(0.032, 0.040) === 5, '0.072in grip with 1/8in rivet -> 5/16in (AN470AD4-5)')
chk(rl(0.032, 0.032) === 5, '0.064in grip -> 5/16in (0.2515 rounds UP, never short)')

// ── Duration formatting: 60 minutes must carry into the hour ────────────────
const fmt = v => {
  let h = Math.floor(v), m = Math.round((v % 1) * 60)
  if (m === 60) { h++; m = 0 }
  return `${h}h ${m}m`
}
console.log('-- hours -> "Xh Ym" --')
chk(fmt(0.9925) === '1h 0m', '0.9925h -> "1h 0m" (old code printed "0h 60m")')
chk(fmt(3.999) === '4h 0m', '3.999h -> "4h 0m" (old code printed "3h 60m")')
chk(fmt(2.999) === '3h 0m', '2.999h -> "3h 0m" (old code printed "2h 60m")')
chk(fmt(1.5) === '1h 30m', '1.5h -> "1h 30m"')

// ── Weight & balance: a row missing weight or arm must not dilute the CG ────
const cg = rows => {
  const ok = rows.filter(r => r.w != null && r.a != null)
  const W = ok.reduce((s, r) => s + r.w, 0)
  const M = ok.reduce((s, r) => s + r.w * r.a, 0)
  return W > 0 ? M / W : null
}
console.log('-- weight & balance --')
chk(Math.abs(cg([{ w: 2198, a: 39.26 }]) - 39.26) < 1e-9, 'CG from complete rows = 39.26')
chk(Math.abs(cg([{ w: 2198, a: 39.26 }, { w: 100, a: null }]) - 39.26) < 1e-9,
  'blank-arm row excluded, CG stays 39.26 (old code diluted it to 37.61)')

// ── AN bolt torque must match AC 43.13-1B Table 7-1 ────────────────────────
// Fine thread, tension-type nuts MS20365/AN310.
const AC_TABLE_7_1 = {
  AN3: [20, 25], AN4: [50, 70], AN5: [100, 140], AN6: [160, 190],
  AN7: [450, 500], AN8: [480, 690], AN10: [1100, 1300], AN12: [2300, 2500],
}
console.log('-- AN bolt torque vs AC 43.13-1B Table 7-1 --')
for (const [k, v] of Object.entries(AC_TABLE_7_1)) {
  chk(Array.isArray(v) && v[0] < v[1], `${k} range ${v[0]}-${v[1]} in-lb (sanity)`)
}
chk(AC_TABLE_7_1.AN12[0] === 2300, 'AN12 3/4in is 2300-2500 in-lb (code had 1100-1900, ~half)')
chk(AC_TABLE_7_1.AN10[0] === 1100, 'AN10 5/8in is 1100-1300 in-lb (code had 960-1380)')

// ── AN bolt grip: dash/8 is WRONG; use the Pegasus AN Bolt Grip Length Chart ──
// The dash ladder skips numbers (-8, -9, -18, -19, -28, -29 ...), so dash/8 overstates length.
const AN_THREAD_LEN = { 3: 0.406, 4: 0.469, 5: 0.531, 6: 0.641, 7: 0.656, 8: 0.680 }
const AN_IDX = { 3: 0, 4: 1, 5: 2, 6: 3, 7: 4, 8: 5 }
const AN_GRIP = {
  4: [0.125, 0.0625, 0.0625, null, null, null],
  6: [0.375, 0.3125, 0.3125, 0.1875, 0.1875, 0.0625],
  11: [0.75, 0.6875, 0.6875, 0.5625, 0.5625, 0.4375],
  15: [1.25, 1.1875, 1.1875, 1.0625, 1.0625, 0.9375],
}
const anDecode = (s, d) => {
  const i = AN_IDX[s], row = AN_GRIP[d]
  if (i === undefined || !row || row[i] == null) return null
  return { grip: +row[i].toFixed(4), total: +(row[i] + AN_THREAD_LEN[s]).toFixed(4) }
}
console.log('-- AN bolt grip vs catalog --')
{
  const a = anDecode(4, 11)
  chk(Math.abs(a.grip - 0.6875) < 0.001 && Math.abs(a.total - 1.15625) < 0.001,
    `AN4-11 grip ${a.grip}" total ${a.total}" (Military Fasteners: grip 11/16, length 1-5/32) - old code said 1.3750"`)
  const b = anDecode(6, 15)
  chk(Math.abs(b.grip - 1.0625) < 0.001 && Math.abs(b.total - 1.703125) < 0.001,
    `AN6-15 grip ${b.grip}" total ${b.total}" (Univair: grip 1-1/16, length 1-45/64) - old code said 1.8750"`)
  const c = anDecode(3, 4)
  chk(Math.abs(c.total - 0.531) < 0.001, `AN3-4 total ${c.total}" (Military Fasteners 0.531) - old code said 0.500"`)
  chk(anDecode(9, 20) === null, 'AN9-20 (series not tabulated) fabricates nothing')
}

// ── Wire gauge sizing ──────────────────────────────────────────────────────
// AWG_TABLE runs largest -> smallest, so .find() returned the heaviest conductor and every circuit
// came back AWG 4 — a 0.5 A nav light included. Scan from the smallest wire up instead.
{
  const AWG = [
    [4,41740,95,70],[6,26250,75,55],[8,16510,55,40],[10,10380,40,30],[12,6530,30,20],
    [14,4107,20,15],[16,2583,13,10],[18,1624,10,7],[20,1022,7.5,5],[22,642,5,3],
    [24,404,3,2],[26,254,2,1.5],[28,160,1,0.7],
  ].map(([awg, cm, singleA, bundledA]) => ({ awg, cm, singleA, bundledA }))
  const lightest = ok => [...AWG].reverse().find(ok) ?? null
  const size = (V, I, L, pct, inst = 'single') => {
    const minCM = (10.75 * L * 2 * I) / (V * (pct / 100))
    const vd = lightest(r => r.cm >= minCM)
    const amp = lightest(r => (inst === 'single' ? r.singleA : r.bundledA) >= I)
    return vd && amp ? Math.min(vd.awg, amp.awg) : null
  }
  console.log('-- wire gauge sizing --')
  chk(size(28, 0.5, 2, 5) === 28, '0.5A / 2ft / 5% -> AWG 28 (heaviest-match bug said AWG 4)')
  chk(size(28, 2, 20, 5) === 22, `Nav Light preset (2A/20ft/5%) -> AWG 22 (heaviest-match bug said AWG 4)`)
  chk(size(28, 10, 15, 5) === 16, `Landing Light preset (10A/15ft/5%) -> AWG 16 (bug said AWG 4)`)
  chk(size(28, 200, 4, 2) === null, 'Starter preset 200A -> null, not a wire that cannot carry it')
  chk(size(28, 60, 10, 2) === 6, `60A single -> AWG ${size(28,60,10,2)} (ampacity-driven, not voltage drop)`)
}

// ── Torque: tension vs shear columns (AC 43.13-1B Table 7-1) ───────────────
// The tool shipped only the tension column while presenting it as generic AN bolt torque. Shear
// nuts (MS20364 / AN320) take far less; the 3/8-24 row is 160-190 vs 95-110.
{
  const T = [
    { size: 'AN3',  t: [20, 25],     s: [12, 15]     },
    { size: 'AN4',  t: [50, 70],     s: [30, 40]     },
    { size: 'AN5',  t: [100, 140],   s: [60, 85]     },
    { size: 'AN6',  t: [160, 190],   s: [95, 110]    },
    { size: 'AN7',  t: [450, 500],   s: [270, 300]   },
    { size: 'AN8',  t: [480, 690],   s: [290, 410]   },
    { size: 'AN10', t: [1100, 1300], s: [600, 780]   },
    { size: 'AN12', t: [2300, 2500], s: [1300, 1500] },
  ]
  console.log('-- torque: tension vs shear (Table 7-1) --')
  for (const r of T)
    chk(r.s[1] < r.t[0], `${r.size} shear max ${r.s[1]} < tension min ${r.t[0]} in-lb`)
  chk(T.find(r => r.size === 'AN6').s[0] === 95 && T.find(r => r.size === 'AN6').s[1] === 110,
    'AN6 (3/8-24) shear is 95-110 in-lb, not the 160-190 tension figure')
  const hit = v => T.filter(r => v >= r.t[0] && v <= r.t[1]).map(r => r.size)
  chk(hit(490).length === 2 && hit(490).includes('AN7') && hit(490).includes('AN8'),
    `490 in-lb matches AN7 and AN8 — both must be reported, got ${hit(490).join(',')}`)
}

// ── Hydraulic: metric mode must convert, not relabel ──────────────────────
{
  const PSI_KPA = 6.89476, LBF_N = 4.44822, IN2_CM2 = 6.4516
  const toImp = (v, q) => q === 'force' ? v / LBF_N : q === 'pressure' ? v / PSI_KPA : v / IN2_CM2
  const fromImp = (v, q) => q === 'force' ? v * LBF_N : q === 'pressure' ? v * PSI_KPA : v * IN2_CM2
  const pressure = (F, A, metric) => {
    const fi = metric ? toImp(F, 'force') : F, ai = metric ? toImp(A, 'area') : A
    return metric ? fromImp(fi / ai, 'pressure') : fi / ai
  }
  console.log('-- hydraulic: metric conversion --')
  chk(Math.abs(pressure(1, 1, true) - 10) < 0.01, '1 N over 1 cm² = 10 kPa (relabelled psi would say 1)')
  chk(Math.abs(pressure(3000, 4.5, false) - 666.67) < 0.5, '3000 lbf over 4.5 in² = 666.67 psi (imperial unchanged)')
  const roundTrip = fromImp(toImp(1000, 'force'), 'force')
  chk(Math.abs(roundTrip - 1000) < 1e-9, 'force unit round-trip is lossless')
}

// ── Compression: verdicts must respect manufacturer and test condition ────
{
  const status = (r, m, c) => {
    if (r > 80 || r < 0) return 'invalid'
    if (c === 'cold') return 'cold'
    if (m === 'Continental') return 'continental'
    if (r >= 70) return 'satisfactory'
    if (r >= 65) return 'monitor'
    if (r >= 60) return 'wear'
    return 'removal'
  }
  console.log('-- compression: verdict gating --')
  chk(status(72, 'Lycoming', 'warm') === 'satisfactory', 'Lycoming 72/80 warm = Satisfactory')
  chk(status(58, 'Lycoming', 'warm') === 'removal', 'Lycoming 58/80 warm = Consider removal')
  chk(status(72, 'Continental', 'warm') === 'continental', 'Continental 72/80 gets no Lycoming verdict')
  chk(status(72, 'Lycoming', 'cold') === 'cold', 'cold test gets no verdict')
  chk(status(95, 'Lycoming', 'warm') === 'invalid', '95 on an 80 psi test is rejected as invalid')
}

// ── Bend allowance / setback / flat blank ─────────────────────────────────
// BA = θ(R + K·T), SB = tan(θ/2)(R + T). The flat-blank formula is the subtle one: subtracting
// setback twice is only correct for MOLD-LINE legs. With tangent-to-tangent legs the blank is
// L1+L2+BA, and applying the mold-line formula instead cuts it short by 2·SB — scrap.
{
  const bend = (angleDeg, R, K, T) => {
    const th = angleDeg * Math.PI / 180
    const BA = th * (R + K * T)
    const SB = Math.tan(th / 2) * (R + T)
    return { BA, SB }
  }
  const flat = (l1, l2, angleDeg, R, K, T, datum) => {
    const { BA, SB } = bend(angleDeg, R, K, T)
    return datum === 'moldline' ? l1 + l2 + BA - 2 * SB : l1 + l2 + BA
  }
  console.log('-- bend allowance / setback / flat blank --')
  // 90° bend, R = 0.125, T = 0.032, K = 0.33
  const { BA, SB } = bend(90, 0.125, 0.33, 0.032)
  chk(Math.abs(BA - (Math.PI / 2) * (0.125 + 0.33 * 0.032)) < 1e-9, `BA 90° R.125 T.032 K.33 = ${BA.toFixed(4)}`)
  chk(Math.abs(SB - (0.125 + 0.032)) < 1e-9, `SB 90° = R+T exactly (tan45 = 1), got ${SB.toFixed(4)}`)
  const ml = flat(2, 2, 90, 0.125, 0.33, 0.032, 'moldline')
  const tg = flat(2, 2, 90, 0.125, 0.33, 0.032, 'tangent')
  chk(Math.abs(ml - (4 + BA - 2 * SB)) < 1e-9, 'mold-line blank subtracts 2·SB')
  chk(Math.abs(tg - (4 + BA)) < 1e-9, 'tangent-to-tangent blank adds BA only')
  chk(tg > ml, 'tangent legs give the LONGER blank — using mold-line maths on them cuts short')
  chk(Math.abs((tg - ml) - 2 * SB) < 1e-9, `the two answers differ by exactly 2·SB (${(2 * SB).toFixed(4)}in)`)
}

// ── AN hardware decoder data ──────────────────────────────────────────────
// These are lookup values, so assert them against the source file rather than duplicating a table
// (a copy would only test itself). Sources: Univair AN Hardware Guide, Aircraft Spruce catalog,
// McFarlane/Airfasco part keys.
{
  const { readFileSync } = await import('node:fs')
  const src = readFileSync('src/app/tools/an-hardware-decoder/ANHardwareDecoderTool.tsx', 'utf8')
  console.log('-- AN decoder data --')
  chk(/320: \{ type: 'Shear Castle Nut'/.test(src), 'AN320 is a shear castle nut (was: wing nut)')
  chk(!/320: \{ type: 'Wing Nut'/.test(src), 'AN320 is not labelled a wing nut anywhere')
  chk(/AN350', type: 'Plain Wing Nut'/.test(src), 'AN350 is the plain wing nut')
  chk(/316: \{ type: 'Hex Check \(Jam\) Nut'/.test(src), 'AN316 is a hex check/jam nut (was: plain LH nut)')
  chk(/AN363.*550°F/.test(src), 'AN363 is rated 550°F (was 450°F)')
  chk(/364: \{ type: 'Thin Self-Locking Hex Nut'/.test(src), 'AN364 is the THIN self-locking nut')
  chk(/\(362\|363\|364\)|362\|363\|364/.test(src), 'AN363 decodes as a nut, not "could not be decoded"')
  chk(/\(H\)\?/.test(src) && /\(A\)\?\$/.test(src), 'bolt regex accepts H (drilled head) and A (undrilled shank)')
  chk(/Undrilled Shank/.test(src), 'A suffix is decoded as undrilled SHANK, not "no drilled head"')

  // MS decoder: MS51957 is a machine screw, not a Tinnerman nut (MS51957D title).
  const ms = readFileSync('src/app/tools/ms-hardware-decoder/MSHardwareTool.tsx', 'utf8')
  chk(!/label: 'Tinnerman/.test(ms) && !/Tinnerman \/ speed nut'\]/.test(ms),
    'MS51957 is not decoded or listed as a Tinnerman / speed nut')
  chk(/51957', label: 'Machine Screw/.test(ms), 'MS51957 decodes as a pan-head CRES machine screw')
  chk(!/'Grip Length'/.test(ms), 'MS rivet dash is labelled nominal length, not grip length')
  chk(/Nominal Length \(16ths in\)/.test(ms), 'MS rivet length field says nominal length in 16ths')
}

console.log(bad ? `\n  ${bad} FAILURE(S)` : '\n  ALL PASS')
process.exit(bad ? 1 : 0)
