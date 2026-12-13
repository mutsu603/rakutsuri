const TideLib=(()=>{
// 調和解析による潮位計算（気象庁60分潮のうち振幅の大きい35分潮）
// 潮位(cm) = Z0 + Σ f*H*cos(V0 + u - κ)   ※κは現地子午線基準
const RAD = Math.PI / 180
function mod360(x) { return ((x % 360) + 360) % 360 }

// 各分潮の平衡潮引数 V = nT*T + ns*s + nh*h + np*p + npp*p1 + ph
// nd: 1日あたりの周期数(種別)  nodal: 節点補正の元になる主要分潮 [名前, 倍数]
const A = {
  Sa:  { c: [0, 0, 1, 0, 0, 0], nd: 0, nodal: [] },
  Ssa: { c: [0, 0, 2, 0, 0, 0], nd: 0, nodal: [] },
  Mm:  { c: [0, 1, 0, -1, 0, 0], nd: 0, nodal: [['Mm', 1]] },
  Mf:  { c: [0, 2, 0, 0, 0, 0], nd: 0, nodal: [['Mf', 1]] },
  '2Q1': { c: [1, -4, 1, 2, 0, 90], nd: 1, nodal: [['O1', 1]] },
  sig1:  { c: [1, -4, 3, 0, 0, 90], nd: 1, nodal: [['O1', 1]] },
  Q1:  { c: [1, -3, 1, 1, 0, 90], nd: 1, nodal: [['O1', 1]] },
  rho1:  { c: [1, -3, 3, -1, 0, 90], nd: 1, nodal: [['O1', 1]] },
  O1:  { c: [1, -2, 1, 0, 0, 90], nd: 1, nodal: [['O1', 1]] },
  MP1: { c: [1, -2, 3, 0, 0, -90], nd: 1, nodal: [['M2', 1]] },
  P1:  { c: [1, 0, -1, 0, 0, 90], nd: 1, nodal: [] },
  K1:  { c: [1, 0, 1, 0, 0, -90], nd: 1, nodal: [['K1', 1]] },
  J1:  { c: [1, 1, 1, -1, 0, -90], nd: 1, nodal: [['J1', 1]] },
  SO1: { c: [1, 2, -1, 0, 0, -90], nd: 1, nodal: [['O1', 1]] },
  OO1: { c: [1, 2, 1, 0, 0, -90], nd: 1, nodal: [['OO1', 1]] },
  '2N2': { c: [2, -4, 2, 2, 0, 0], nd: 2, nodal: [['M2', 1]] },
  mu2: { c: [2, -4, 4, 0, 0, 0], nd: 2, nodal: [['M2', 1]] },
  N2:  { c: [2, -3, 2, 1, 0, 0], nd: 2, nodal: [['M2', 1]] },
  nu2: { c: [2, -3, 4, -1, 0, 0], nd: 2, nodal: [['M2', 1]] },
  OP2: { c: [2, -2, 0, 0, 0, 180], nd: 2, nodal: [['O1', 1]] },
  M2:  { c: [2, -2, 2, 0, 0, 0], nd: 2, nodal: [['M2', 1]] },
  MKS2: { c: [2, -2, 4, 0, 0, 0], nd: 2, nodal: [['M2', 1], ['K2', 1]] },
  lam2: { c: [2, -1, 0, 1, 0, 180], nd: 2, nodal: [['M2', 1]] },
  L2:  { c: [2, -1, 2, -1, 0, 180], nd: 2, nodal: [['M2', 1]] },
  T2:  { c: [2, 0, -1, 0, 1, 0], nd: 2, nodal: [] },
  S2:  { c: [2, 0, 0, 0, 0, 0], nd: 2, nodal: [] },
  K2:  { c: [2, 0, 2, 0, 0, 0], nd: 2, nodal: [['K2', 1]] },
  MSN2: { c: [2, 1, 0, -1, 0, 0], nd: 2, nodal: [['M2', 1], ['M2', -1]] },
  KJ2: { c: [2, 1, 2, -1, 0, -180], nd: 2, nodal: [['K1', 1], ['J1', 1]] },
  '2SM2': { c: [2, 2, -2, 0, 0, 0], nd: 2, nodal: [['M2', -1]] },
  MO3: { c: [3, -4, 3, 0, 0, 90], nd: 3, nodal: [['M2', 1], ['O1', 1]] },
  M3:  { c: [3, -3, 3, 0, 0, 180], nd: 3, nodal: [['M2', 1], ['M2', 0.5]] },
  MK3: { c: [3, -2, 3, 0, 0, -90], nd: 3, nodal: [['M2', 1], ['K1', 1]] },
  M4:  { c: [4, -4, 4, 0, 0, 0], nd: 4, nodal: [['M2', 2]] },
  MS4: { c: [4, -2, 2, 0, 0, 0], nd: 4, nodal: [['M2', 1]] }
}

// 基本分潮の節点補正 f, u（Schureman）
function base(name, N) {
  const c1 = Math.cos(N * RAD), c2 = Math.cos(2 * N * RAD), c3 = Math.cos(3 * N * RAD)
  const s1 = Math.sin(N * RAD), s2 = Math.sin(2 * N * RAD), s3 = Math.sin(3 * N * RAD)
  switch (name) {
    case 'M2': return { f: 1.0004 - 0.0373 * c1 + 0.0002 * c2, u: -2.14 * s1 }
    case 'O1': return { f: 1.0089 + 0.1871 * c1 - 0.0147 * c2 + 0.0014 * c3, u: 10.8 * s1 - 1.34 * s2 + 0.19 * s3 }
    case 'K1': return { f: 1.006 + 0.115 * c1 - 0.0088 * c2 + 0.0006 * c3, u: -8.86 * s1 + 0.68 * s2 - 0.07 * s3 }
    case 'J1': return { f: 1.0129 + 0.1676 * c1 - 0.017 * c2 + 0.0016 * c3, u: -12.94 * s1 + 1.34 * s2 - 0.19 * s3 }
    case 'OO1': return { f: 1.1027 + 0.6504 * c1 + 0.0317 * c2 - 0.0014 * c3, u: -36.68 * s1 + 4.02 * s2 - 0.57 * s3 }
    case 'K2': return { f: 1.0241 + 0.2863 * c1 + 0.0083 * c2 - 0.0015 * c3, u: -17.74 * s1 + 0.68 * s2 - 0.04 * s3 }
    case 'Mm': return { f: 1.0 - 0.13 * c1 + 0.0013 * c2, u: 0 }
    case 'Mf': return { f: 1.043 + 0.414 * c1, u: -23.7 * s1 + 2.7 * s2 - 0.4 * s3 }
  }
  return { f: 1, u: 0 }
}

// ms: UNIXミリ秒(UTC)
function tideHeight(port, ms) {
  const d = ms / 86400000 - 10957.5 // J2000.0からの日数
  const utH = (((ms % 86400000) + 86400000) % 86400000) / 3600000
  const T = 15 * utH - 180
  const s = 218.3165 + 13.17639648 * d
  const h = 280.4661 + 0.98564736 * d
  const p = 83.3535 + 0.1114041 * d
  const N = 125.0445 - 0.05295377 * d
  const p1 = 282.9384 + 0.00004708 * d
  const L = port.lon

  const cache = {}
  let z = port.z0
  for (const k in port.cons) {
    const a = A[k]
    if (!a) continue
    const co = a.c
    const V = co[0] * T + co[1] * s + co[2] * h + co[3] * p + co[4] * p1 + co[5] + a.nd * L
    let f = 1, u = 0
    for (const [b, m] of a.nodal) {
      if (!cache[b]) cache[b] = base(b, N)
      f *= Math.pow(cache[b].f, Math.abs(m))
      u += m * cache[b].u
    }
    const c = port.cons[k]
    z += f * c.amp * Math.cos(mod360(V + u - c.lag) * RAD)
  }
  return z
}

// ---- 1日分の高速計算 ----
// 各分潮を「その日の開始時点の位相＋一定の角速度」で表し、
// 三角関数は分潮ごとに初期値と刻みの回転だけ計算して、あとは漸化式で足し込む。
const SERIES_STEP = 5 // 分
const RATE = { T: 15, s: 0.54901652, h: 0.04106864, p: 0.00464184, p1: 0.00000196 } // 度/時

// 戻り値: 長さ 1440/5+3=291 の配列。series[i] は (i-1)*5 分後の潮位。
//         series[1] が0:00、series[289] が24:00。両端は極値検出用の余白。
function daySeries(port, dayStartMs) {
  const t0 = dayStartMs - SERIES_STEP * 60000
  const n = 1440 / SERIES_STEP + 3
  const out = new Array(n)
  for (let i = 0; i < n; i++) out[i] = port.z0

  // 開始時点の天文引数
  const d = t0 / 86400000 - 10957.5
  const utH = (((t0 % 86400000) + 86400000) % 86400000) / 3600000
  const T = 15 * utH - 180
  const s = 218.3165 + 13.17639648 * d
  const h = 280.4661 + 0.98564736 * d
  const p = 83.3535 + 0.1114041 * d
  const p1 = 282.9384 + 0.00004708 * d
  // 節点補正はその日の正午の値で一定とみなす
  const Nmid = 125.0445 - 0.05295377 * (dayStartMs / 86400000 + 0.5 - 10957.5)
  const cache = {}

  for (const k in port.cons) {
    const a = A[k]
    if (!a) continue
    const co = a.c
    let f = 1, u = 0
    for (let j = 0; j < a.nodal.length; j++) {
      const b = a.nodal[j][0], m = a.nodal[j][1]
      if (!cache[b]) cache[b] = base(b, Nmid)
      f *= Math.pow(cache[b].f, Math.abs(m))
      u += m * cache[b].u
    }
    const c = port.cons[k]
    const amp = f * c.amp
    const V = co[0] * T + co[1] * s + co[2] * h + co[3] * p + co[4] * p1 + co[5] + a.nd * port.lon
    const phi = mod360(V + u - c.lag) * RAD
    const omega = (co[0] * RATE.T + co[1] * RATE.s + co[2] * RATE.h + co[3] * RATE.p + co[4] * RATE.p1) // 度/時
    const dl = omega * (SERIES_STEP / 60) * RAD
    const cd = Math.cos(dl), sd = Math.sin(dl)
    let cc = Math.cos(phi), ss = Math.sin(phi)
    for (let i = 0; i < n; i++) {
      out[i] += amp * cc
      const c2 = cc * cd - ss * sd
      ss = ss * cd + cc * sd
      cc = c2
    }
  }
  return out
}

// series から満潮・干潮を求める（放物線補間で刻みより細かい時刻を出す）
// 戻り値: [{ type:'H'|'L', min:0..1439(0時からの分), h:潮位cm }, ...] 時刻順
function findExtremes(series) {
  const out = []
  for (let i = 1; i < series.length - 1; i++) {
    const y0 = series[i - 1], y1 = series[i], y2 = series[i + 1]
    const isH = y1 > y0 && y1 >= y2
    const isL = y1 < y0 && y1 <= y2
    if (!isH && !isL) continue
    const den = y0 - 2 * y1 + y2
    const off = den !== 0 ? (0.5 * (y0 - y2)) / den : 0
    const min = Math.round(((i - 1) + off) * SERIES_STEP)
    const hh = den !== 0 ? y1 - ((y0 - y2) * (y0 - y2)) / (8 * den) : y1
    if (min < 0 || min >= 1440) continue
    out.push({ type: isH ? 'H' : 'L', min, h: hh })
  }
  return out
}

// 港ごとの計算窓口。補助港（port.sub がある港）は、基準港の潮位を次のように補正して使う。
//   補助港の潮位 = z0 + ratio × (基準港の潮位(t − dt) − 基準港のz0)
//   dt: 基準港との時刻差(分。正なら基準港より遅い), ratio: 振幅比, z0: 補助港の平均水面の高さ(cm)
// 戻り値: { series(dayStartMs), height(ms) }
function calcFor(port, ports) {
  if (!port.sub) {
    return {
      series: (startMs) => daySeries(port, startMs),
      height: (ms) => tideHeight(port, ms)
    }
  }
  let ref = null
  for (let i = 0; i < ports.length; i++) { if (ports[i].id === port.sub.of) ref = ports[i] }
  if (!ref) ref = ports[0]
  const shift = port.sub.dt * 60000
  const ratio = port.sub.ratio
  const z0 = port.z0
  return {
    series: (startMs) => {
      const raw = daySeries(ref, startMs - shift)
      const out = new Array(raw.length)
      for (let i = 0; i < raw.length; i++) out[i] = z0 + ratio * (raw[i] - ref.z0)
      return out
    },
    height: (ms) => z0 + ratio * (tideHeight(ref, ms - shift) - ref.z0)
  }
}
return{calcFor,findExtremes,daySeries}})();
const Moon=(()=>{
// 月齢（朔からの経過日数）と潮名（大潮・中潮・小潮・長潮・若潮）の判定
const RAD = Math.PI / 180
const DAY = 86400000
function mod360(x) { return ((x % 360) + 360) % 360 }

// 月と太陽の黄経差（離角, 度）。主要な周期項のみの近似式。
function elongation(ms) {
  const d = ms / DAY - 10957.5
  const L = 280.46 + 0.9856474 * d // 太陽平均黄経
  const Lm = 218.316 + 13.176396 * d // 月平均黄経
  const M = 357.529 + 0.98560028 * d // 太陽平均近点角
  const Mm = 134.963 + 13.064993 * d // 月平均近点角
  const F = 93.272 + 13.22935 * d // 月の昇交点からの角距離
  const D = Lm - L
  const lamM = Lm + 6.289 * Math.sin(Mm * RAD) + 1.274 * Math.sin((2 * D - Mm) * RAD)
    + 0.658 * Math.sin(2 * D * RAD) + 0.214 * Math.sin(2 * Mm * RAD)
    - 0.186 * Math.sin(M * RAD) - 0.114 * Math.sin(2 * F * RAD)
  const lamS = L + 1.915 * Math.sin(M * RAD) + 0.02 * Math.sin(2 * M * RAD)
  return mod360(lamM - lamS)
}

// ms 以前で最も近い朔（新月）の時刻(ms)
function prevNewMoon(ms) {
  const RATE = 12.19075 // 離角の平均変化 度/日
  let t = ms - (elongation(ms) / RATE) * DAY
  for (let i = 0; i < 4; i++) {
    let e = elongation(t)
    if (e > 180) e -= 360
    t -= (e / RATE) * DAY
  }
  return t
}

// 潮名テーブル: 正午の月齢の整数部(0〜29) → 潮名
// 一般の潮見表(2026年12月・31日分)と照合して決めた対応。
const NAMES = [
  'spring', 'spring',                      // 0,1
  'middle', 'middle', 'middle', 'middle',  // 2-5
  'neap', 'neap', 'neap',                  // 6-8
  'long',                                  // 9
  'young',                                 // 10
  'middle', 'middle',                      // 11,12
  'spring', 'spring', 'spring', 'spring',  // 13-16
  'middle', 'middle', 'middle', 'middle',  // 17-20
  'neap', 'neap',                          // 21,22
  'long',                                  // 23
  'young',                                 // 24
  'middle', 'middle',                      // 25,26
  'spring', 'spring', 'spring'             // 27,28,29
]

// dayStartMs: その日のローカル0時(ms)
// 戻り値: { age: 正午の月齢, key: 潮名キー }
function moonInfo(dayStartMs) {
  const noon = dayStartMs + DAY / 2
  const age = (noon - prevNewMoon(noon)) / DAY
  const idx = Math.min(NAMES.length - 1, Math.floor(age))
  return { age, key: NAMES[idx] }
}

const TIDE_NAME = {
  ja: { spring: '大潮', middle: '中潮', neap: '小潮', long: '長潮', young: '若潮' },
  en: { spring: 'SPRING', middle: 'MIDDLE', neap: 'NEAP', long: 'LONG', young: 'YOUNG' }
}
return{moonInfo,TIDE_NAME}})();
// 基準港データ（調和定数）。tools/add-port.mjs で追加できる。
// amp: 振幅(cm) / lag: 遅角κ(度) / z0: 潮位表基準面から平均水面までの高さ(cm)
// lon: 遅角の基準子午線(度)。気象庁の分潮一覧表の経度（現地子午線）を使う。
// approx: true は推定した港（精度はやや落ちる）。sub は補助港（基準港 of からの補正: 時刻差dt分・振幅比ratio）。
const PORTS0 = [
  {
    id: 'matsuyama',
    name: 'MATSUYAMA',
    jp: '松山',
    lat: 33.86666666666667,
    lon: 132.7122222222222,
    z0: 190,
    cons: {
      Sa: { amp: 14.63, lag: 153.13 },
      Ssa: { amp: 1.74, lag: 48.25 },
      Mm: { amp: 0.5, lag: 119.08 },
      Mf: { amp: 0.61, lag: 85.37 },
      '2Q1': { amp: 0.58, lag: 168.14 },
      sig1: { amp: 0.74, lag: 204.2 },
      Q1: { amp: 4.5, lag: 175.2 },
      rho1: { amp: 0.83, lag: 175.5 },
      O1: { amp: 22.39, lag: 186.42 },
      MP1: { amp: 0.84, lag: 269.8 },
      P1: { amp: 9.5, lag: 207.65 },
      K1: { amp: 30.61, lag: 207.96 },
      J1: { amp: 1.59, lag: 244.63 },
      SO1: { amp: 1.27, lag: 348.93 },
      OO1: { amp: 1.05, lag: 276.14 },
      '2N2': { amp: 2.31, lag: 243.75 },
      mu2: { amp: 0.62, lag: 135.9 },
      N2: { amp: 17.82, lag: 253.49 },
      nu2: { amp: 3.77, lag: 257.73 },
      OP2: { amp: 0.47, lag: 289.65 },
      M2: { amp: 99.1, lag: 263.82 },
      MKS2: { amp: 0.85, lag: 69.1 },
      lam2: { amp: 1.65, lag: 286.25 },
      L2: { amp: 3.97, lag: 283.12 },
      T2: { amp: 2.4, lag: 286.63 },
      S2: { amp: 40.92, lag: 291.97 },
      K2: { amp: 11.64, lag: 288.52 },
      MSN2: { amp: 0.69, lag: 148.47 },
      KJ2: { amp: 0.55, lag: 108.04 },
      '2SM2': { amp: 1.17, lag: 168.98 },
      MO3: { amp: 0.6, lag: 173.14 },
      M3: { amp: 0.41, lag: 331.53 },
      MK3: { amp: 0.41, lag: 181.24 },
      M4: { amp: 0.61, lag: 251.21 },
      MS4: { amp: 0.47, lag: 292.87 }
    }
  },
  {
    id: 'uwajima',
    name: 'UWAJIMA',
    jp: '宇和島',
    lat: 33.233333333333334,
    lon: 132.5511111111111,
    z0: 130,
    cons: {
      Sa: { amp: 14.23, lag: 147.79 },
      Ssa: { amp: 1.91, lag: 43.5 },
      Mm: { amp: 0.41, lag: 110.79 },
      Mf: { amp: 0.41, lag: 85 },
      '2Q1': { amp: 0.51, lag: 154.94 },
      sig1: { amp: 0.65, lag: 168.8 },
      Q1: { amp: 3.85, lag: 163.34 },
      rho1: { amp: 0.66, lag: 164.3 },
      O1: { amp: 18.64, lag: 174.64 },
      MP1: { amp: 0.34, lag: 219.77 },
      P1: { amp: 7.88, lag: 193.32 },
      K1: { amp: 24.61, lag: 195.05 },
      J1: { amp: 1.28, lag: 220.19 },
      SO1: { amp: 0.4, lag: 318.66 },
      OO1: { amp: 0.82, lag: 248.54 },
      '2N2': { amp: 1.46, lag: 193.12 },
      mu2: { amp: 1.42, lag: 180.07 },
      N2: { amp: 10.73, lag: 201.74 },
      nu2: { amp: 2.05, lag: 203.36 },
      OP2: { amp: 0.02, lag: 72.21 },
      M2: { amp: 57.17, lag: 209.48 },
      MKS2: { amp: 0.29, lag: 45.11 },
      lam2: { amp: 0.57, lag: 237.51 },
      L2: { amp: 1.78, lag: 226.91 },
      T2: { amp: 1.66, lag: 223.69 },
      S2: { amp: 24.44, lag: 234.25 },
      K2: { amp: 6.73, lag: 230.76 },
      MSN2: { amp: 0.22, lag: 132.1 },
      KJ2: { amp: 0.39, lag: 53.25 },
      '2SM2': { amp: 0.36, lag: 147.41 },
      MO3: { amp: 0.27, lag: 122.72 },
      M3: { amp: 0.39, lag: 210.13 },
      MK3: { amp: 0.21, lag: 150.67 },
      M4: { amp: 0.46, lag: 180.21 },
      MS4: { amp: 0.39, lag: 217.87 }
    }
  },
  {
    id: 'imabari',
    name: 'IMABARI',
    jp: '今治',
    lat: 34.06667,
    lon: 133,
    z0: 200,
    approx: true,
    approxFrom: 'matsuyama',
    cons: {
      M2: { amp: 99.71, lag: 313.35 },
      S2: { amp: 37.17, lag: 347 },
      K1: { amp: 31.67, lag: 233.95 },
      O1: { amp: 22.91, lag: 211.23 },
      '2Q1': { amp: 0.59, lag: 192.95 },
      sig1: { amp: 0.76, lag: 229.01 },
      Q1: { amp: 4.6, lag: 200.01 },
      rho1: { amp: 0.85, lag: 200.31 },
      SO1: { amp: 1.3, lag: 13.74 },
      OP2: { amp: 0.48, lag: 314.46 },
      MP1: { amp: 0.85, lag: 319.33 },
      P1: { amp: 9.83, lag: 233.64 },
      J1: { amp: 1.65, lag: 270.62 },
      OO1: { amp: 1.09, lag: 302.13 },
      KJ2: { amp: 0.57, lag: 134.03 },
      '2N2': { amp: 2.32, lag: 293.28 },
      mu2: { amp: 0.62, lag: 185.43 },
      N2: { amp: 17.93, lag: 303.02 },
      nu2: { amp: 3.79, lag: 307.26 },
      lam2: { amp: 1.66, lag: 335.78 },
      L2: { amp: 3.99, lag: 332.65 },
      MKS2: { amp: 0.86, lag: 118.63 },
      MSN2: { amp: 0.69, lag: 198 },
      '2SM2': { amp: 1.18, lag: 218.51 },
      MO3: { amp: 0.6, lag: 222.67 },
      M3: { amp: 0.41, lag: 21.06 },
      MK3: { amp: 0.41, lag: 230.77 },
      M4: { amp: 0.61, lag: 300.74 },
      MS4: { amp: 0.47, lag: 342.4 },
      T2: { amp: 2.18, lag: 341.66 },
      K2: { amp: 10.57, lag: 343.55 },
      Sa: { amp: 14.63, lag: 153.13 },
      Ssa: { amp: 1.74, lag: 48.25 },
      Mm: { amp: 0.5, lag: 119.08 },
      Mf: { amp: 0.61, lag: 85.37 }
    }
  },
  {
    id: 'kouchi',
    name: 'KOUCHI',
    jp: '高知',
    lat: 33.26667,
    lon: 133.56917,
    z0: 108,
    cons: {
      Sa: { amp: 14.73, lag: 149.72 },
      Ssa: { amp: 1.58, lag: 29.93 },
      Mm: { amp: 0.61, lag: 94.98 },
      Mf: { amp: 0.77, lag: 97.65 },
      '2Q1': { amp: 0.49, lag: 148.27 },
      sig1: { amp: 0.58, lag: 154.22 },
      Q1: { amp: 3.5, lag: 158.38 },
      rho1: { amp: 0.62, lag: 162.55 },
      O1: { amp: 16.77, lag: 169.69 },
      MP1: { amp: 0.31, lag: 173.95 },
      P1: { amp: 7.08, lag: 187.13 },
      K1: { amp: 21.77, lag: 189.34 },
      J1: { amp: 1.16, lag: 209.81 },
      SO1: { amp: 0.22, lag: 268.3 },
      OO1: { amp: 0.72, lag: 235.62 },
      '2N2': { amp: 1.23, lag: 162.7 },
      mu2: { amp: 1.37, lag: 175.54 },
      N2: { amp: 9, lag: 168.35 },
      nu2: { amp: 1.72, lag: 167.16 },
      OP2: { amp: 0.19, lag: 20.77 },
      M2: { amp: 49.31, lag: 173.42 },
      MKS2: { amp: 0.08, lag: 303.84 },
      lam2: { amp: 0.49, lag: 177.62 },
      L2: { amp: 1.58, lag: 181.01 },
      T2: { amp: 1.4, lag: 194.73 },
      S2: { amp: 21.87, lag: 197.5 },
      K2: { amp: 6.05, lag: 192.37 },
      MSN2: { amp: 0.08, lag: 50.36 },
      KJ2: { amp: 0.35, lag: 18.92 },
      '2SM2': { amp: 0.1, lag: 68.08 },
      MO3: { amp: 0.03, lag: 275.13 },
      M3: { amp: 0.55, lag: 178.91 },
      MK3: { amp: 0.13, lag: 259.82 },
      M4: { amp: 0.16, lag: 350.24 },
      MS4: { amp: 0.19, lag: 21.33 }
    }
  },
  {
    id: 'katashima',
    name: 'KATASHIMA',
    jp: '片島',
    lat: 32.91667,
    lon: 132.7,
    z0: 117,
    approx: true,
    approxFrom: 'uwajima',
    cons: {
      M2: { amp: 53.4, lag: 179 },
      S2: { amp: 22.9, lag: 204.4 },
      K1: { amp: 21.5, lag: 190 },
      O1: { amp: 17.3, lag: 171 },
      '2Q1': { amp: 0.47, lag: 151.3 },
      sig1: { amp: 0.6, lag: 165.16 },
      Q1: { amp: 3.57, lag: 159.7 },
      rho1: { amp: 0.61, lag: 160.66 },
      SO1: { amp: 0.37, lag: 315.02 },
      OP2: { amp: 0.02, lag: 68.57 },
      MP1: { amp: 0.32, lag: 189.29 },
      P1: { amp: 6.88, lag: 188.27 },
      J1: { amp: 1.12, lag: 215.14 },
      OO1: { amp: 0.72, lag: 243.49 },
      KJ2: { amp: 0.34, lag: 48.2 },
      '2N2': { amp: 1.36, lag: 162.64 },
      mu2: { amp: 1.33, lag: 149.59 },
      N2: { amp: 10.02, lag: 171.26 },
      nu2: { amp: 1.91, lag: 172.88 },
      lam2: { amp: 0.53, lag: 207.03 },
      L2: { amp: 1.66, lag: 196.43 },
      MKS2: { amp: 0.27, lag: 14.63 },
      MSN2: { amp: 0.21, lag: 101.62 },
      '2SM2': { amp: 0.34, lag: 116.93 },
      MO3: { amp: 0.25, lag: 92.24 },
      M3: { amp: 0.36, lag: 179.65 },
      MK3: { amp: 0.2, lag: 120.19 },
      M4: { amp: 0.43, lag: 149.73 },
      MS4: { amp: 0.36, lag: 187.39 },
      T2: { amp: 1.56, lag: 193.84 },
      K2: { amp: 6.31, lag: 200.91 },
      Sa: { amp: 14.23, lag: 147.79 },
      Ssa: { amp: 1.91, lag: 43.5 },
      Mm: { amp: 0.41, lag: 110.79 },
      Mf: { amp: 0.41, lag: 85 }
    }
  },
  {
    id: 'yobokori',
    name: 'YOBOKORI',
    jp: '与侈',
    lat: 33.38852,
    lon: 132.07946,
    z0: 155.4,
    approx: true,
    sub: { of: 'matsuyama', dt: -45, ratio: 0.73 },
    cons: {}
  },
  {
    id: 'yawatahama',
    name: 'YAWATAHAMA',
    jp: '八幡浜',
    lat: 33.45863,
    lon: 132.41541,
    z0: 137.7,
    approx: true,
    sub: { of: 'uwajima', dt: 6, ratio: 0.99 },
    cons: {}
  }
]
