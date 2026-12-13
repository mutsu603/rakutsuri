// 潮汐モデル NAO.99Jb（国立天文台）の格子から、指定座標の潮位を推計する
let modelData;
function getModel() {
  if (modelData === undefined) modelData = JSON.parse(q('select json from model')[0]?.json || 'null');
  return modelData;
}
function modelPort(at) {
  const m = getModel();
  if (!m || !at) return null;
  const [lat, lon] = at, y = (65 - lat) * 12, x = (lon - 110) * 12;
  const cells = m.cells.map(c => [Math.hypot(c[0] - y, c[1] - x), c]).filter(c => c[0] < 3).sort((a, b) => a[0] - b[0]);
  if (!cells.length) return null;
  let near = cells.filter(c => c[0] <= 1.2);
  if (!near.length) near = cells.slice(0, 1);
  const sw = near.reduce((s, c) => s + 1 / (c[0] + .1) ** 2, 0), cons = {};
  m.keys.forEach((k, i) => {
    let re = 0, im = 0;
    for (const [d, c] of near) { const w = 1 / (d + .1) ** 2 / sw; re += w * c[2 + i * 2]; im += w * c[3 + i * 2]; }
    cons[k] = {amp: Math.hypot(re, im), lag: (Math.atan2(im, re) * 180 / Math.PI + (k.endsWith('2') ? 2 : 1) * lon + 720) % 360};
  });
  const ref = PORTS0.filter(p => p.cons.Sa).sort((a, b) => Math.hypot(a.lat - lat, a.lon - lon) - Math.hypot(b.lat - lat, b.lon - lon))[0];
  for (const k of ['Sa', 'Ssa', 'Mm', 'Mf']) cons[k] = ref.cons[k];
  const z0 = ['M2', 'S2', 'K1', 'O1'].reduce((s, k) => s + cons[k].amp, 0);
  return {id: 'model', jp: '推計', lat, lon, z0, cons, km: Math.round(cells[0][0] * 9.3)};
}
