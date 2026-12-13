// T-REX3用 add-port.mjs から移植
const MAP = {
  Sa: 'Sa', Ssa: 'Ssa', Mm: 'Mm', Mf: 'Mf', '2Q1': '2Q1', 'σ1': 'sig1', Q1: 'Q1', 'ρ1': 'rho1',
  O1: 'O1', MP1: 'MP1', P1: 'P1', K1: 'K1', J1: 'J1', SO1: 'SO1', OO1: 'OO1', '2N2': '2N2',
  'μ2': 'mu2', N2: 'N2', 'ν2': 'nu2', OP2: 'OP2', M2: 'M2', MKS2: 'MKS2', 'λ2': 'lam2', L2: 'L2',
  T2: 'T2', S2: 'S2', K2: 'K2', MSN2: 'MSN2', KJ2: 'KJ2', '2SM2': '2SM2', MO3: 'MO3', M3: 'M3',
  MK3: 'MK3', M4: 'M4', MS4: 'MS4'
}
const REQUIRED = ['M2', 'S2', 'K1', 'O1']

// 方法2: 各分潮を、どの主要分潮との比で推定するか
const INFER_FROM = {
  '2Q1': 'O1', sig1: 'O1', Q1: 'O1', rho1: 'O1', SO1: 'O1', OP2: 'O1',
  MP1: 'M2', P1: 'K1', J1: 'K1', OO1: 'K1', KJ2: 'K1',
  '2N2': 'M2', mu2: 'M2', N2: 'M2', nu2: 'M2', lam2: 'M2', L2: 'M2', MKS2: 'M2', MSN2: 'M2', '2SM2': 'M2',
  MO3: 'M2', M3: 'M2', MK3: 'M2', M4: 'M2', MS4: 'M2',
  T2: 'S2', K2: 'S2'
}
const COPY_KEYS = ['Sa', 'Ssa', 'Mm', 'Mf'] // 長周期の分潮は基準港の値をそのまま使う
function parseTable(text, start) {
  const t = text.replace(/\r/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  const ym = (start && start.match(/(\d{4})-(\d\d)/)) || t.match(/(\d{4})年\s*(\d{1,2})月/)
  if (!ym) throw Error('表から年月（例: 2026年12月）を読み取れません。表のタイトル行も含めて貼り付けてください')
  const year = Number(ym[1]), month = Number(ym[2])
  const tok = t.split(/\s+/).filter(Boolean)
  const isTime = (x) => /^(\d{1,2}:\d{2}|--:--)$/.test(x || '')
  const isH = (x) => /^(-?\d+|---)$/.test(x || '')
  const refs = []
  let days = 0, add = 0, prev = 0
  for (let i = 0; i < tok.length - 11; i++) {
    if (!(/^\d{1,2}$/.test(tok[i]) && /^[月火水木金土日]$/.test(tok[i + 1]) && /^[大中小長若]$/.test(tok[i + 2]))) continue
    const day = Number(tok[i])
    const ht = [tok[i + 3], tok[i + 4]], hh = [tok[i + 5], tok[i + 6]], lt = [tok[i + 7], tok[i + 8]], lh = [tok[i + 9], tok[i + 10]]
    if (![...ht, ...lt].every(isTime) || ![...hh, ...lh].every(isH)) continue
    if (day < prev) add++
    prev = day
    const base = Date.UTC(year, month - 1 + add, day) - 9 * 3600000 // 日本時間の0時
    const push = (tt, hv, type) => {
      if (tt === '--:--' || hv === '---') return
      const [h, m] = tt.split(':').map(Number)
      refs.push({ day: days, t: base + (h * 60 + m) * 60000, type, h: Number(hv) })
    }
    push(ht[0], hh[0], 'H'); push(ht[1], hh[1], 'H'); push(lt[0], lh[0], 'L'); push(lt[1], lh[1], 'L')
    days++
  }
  if (days < 20) throw Error(`表から読み取れた日数が ${days} 日しかありません（20日以上必要）。1か月分の表を貼り付けてください`)
  return { year, month, refs, days }
}
function fitFromTable(ref, text, start) {
  const lib = TideLib
  const { year, month, refs, days } = parseTable(text, start)
  const startDay = Math.floor((refs[0].t + 9 * 3600000) / 86400000) * 86400000 - 9 * 3600000
  const ex = []
  for (let d = -1; d <= days + 1; d++) {
    const day = startDay + d * 86400000
    for (const e of lib.findExtremes(lib.daySeries(ref, day))) ex.push({ t: day + e.min * 60000, type: e.type, h: e.h })
  }
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length
  const rms = (a) => Math.sqrt(avg(a.map((x) => x * x)))
  // 表の各満干潮に、補正後の基準港の満干潮を対応させて、時刻差・潮位差を求める
  const evalP = (dt, ratio, dz, sel) => {
    const A = [], B = []
    const m = ex.map((e) => ({ t: e.t + dt * 60000, type: e.type, h: ref.z0 + dz + ratio * (e.h - ref.z0) }))
    for (const r of refs) {
      if (!sel(r.day)) continue
      let c = null, cd = Infinity
      for (const e of m) { if (e.type !== r.type) continue; const dd = Math.abs(e.t - r.t); if (dd < cd) { cd = dd; c = e } }
      if (c && cd < 180 * 60000) { A.push((c.t - r.t) / 60000); B.push(c.h - r.h) }
    }
    return { A, B }
  }
  const search = (sel, dtRange, ratioRange) => {
    let best = null
    for (let dt = dtRange[0]; dt <= dtRange[1]; dt += dtRange[2]) {
      for (let ratio = ratioRange[0]; ratio <= ratioRange[1] + 1e-9; ratio += ratioRange[2]) {
        const b = evalP(dt, ratio, 0, sel)
        if (b.A.length < 10) continue
        const dz = -avg(b.B)
        const q = evalP(dt, ratio, dz, sel)
        const J = rms(q.A) / 10 + rms(q.B) / 10
        if (!best || J < best.J) best = { J, dt, ratio, dz }
      }
    }
    return best
  }
  const fit = (sel) => {
    let b = search(sel, [-240, 240, 6], [0.5, 1.8, 0.04])
    b = search(sel, [b.dt - 6, b.dt + 6, 1], [b.ratio - 0.04, b.ratio + 0.04, 0.01])
    return b
  }
  const all = () => true
  const best = fit(all)
  const r = evalP(best.dt, best.ratio, best.dz, all)
  const z0 = Math.round((ref.z0 + best.dz) * 10) / 10
  const ratio = Math.round(best.ratio * 100) / 100
  const note = `${days}日分を読み取りました。表との差の目安：時刻 約${rms(r.A).toFixed(0)}分、潮位 約${rms(r.B).toFixed(0)}cm`
  return { dt: best.dt, ratio, z0, note }
}
