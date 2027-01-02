// 気象データの自動取得（Open-Meteo）。送るのは座標と日付だけ
// 気象モデルの切り替え（ここを書き換えて、GitHubに登録し直す）
//   'best_match'    … 自動（従来どおり。過去分はERA5）
//   'jma_seamless'  … 気象庁
//   'ecmwf_ifs025'  … ECMWF
// 気象庁・ECMWFは、取れない日や項目があれば自動の値で補う
const WX_MODEL = 'best_match'
const DIRS = ['北','北北東','北東','東北東','東','東南東','南東','南南東','南','南南西','南西','西南西','西','西北西','北西','北北西'];
const dirName = deg => DIRS[Math.round(deg / 22.5) % 16];
const sky = c => c == null ? '' : c >= 95 ? '雷電' : (c >= 71 && c <= 77) || c === 85 || c === 86 ? '雪' : c >= 51 ? '雨' : c >= 3 ? '曇' : '晴れ';
const fix1 = v => v == null ? '' : v.toFixed(1);
async function getJson(url) {
  const r = await fetch(url, {signal: AbortSignal.timeout(10000)});
  if (!r.ok) throw Error(r.status);
  return r.json();
}
// 海水温：釣り場が陸上で取れないときは、周辺の海上で最も近い地点の値を使う（約5km・10km・20km先まで）
const AROUND = [[0, 0], ...[.05, .1, .2].flatMap(r => Array.from({length: 8}, (_, k) => [r * Math.sin(k * Math.PI / 4), r * Math.cos(k * Math.PI / 4)]))];
async function seaTemps(at, from, to) {
  const pts = AROUND.map(([dy, dx]) => [at[0] + dy, at[1] + dx / Math.cos(at[0] * Math.PI / 180)]);
  const j = await getJson(`https://marine-api.open-meteo.com/v1/marine?latitude=${pts.map(p => p[0].toFixed(3))}&longitude=${pts.map(p => p[1].toFixed(3))}&timezone=Asia%2FTokyo&start_date=${from}&end_date=${to}&hourly=sea_surface_temperature`);
  const list = Array.isArray(j) ? j : [j];
  return (date, hour) => {
    for (const x of list) { const v = x.hourly?.sea_surface_temperature?.[x.hourly.time.indexOf(`${date}T${String(hour).padStart(2, '0')}:00`)]; if (v != null) return v; }
    return null;
  };
}
// 指定のモデルで取得し、取れなければ自動（従来の取得方法）で補う
async function getWx(where, date, prev, recent) {
  const vars = `&start_date=${prev}&end_date=${date}&wind_speed_unit=ms&hourly=temperature_2m,weather_code,wind_speed_10m,wind_direction_10m,pressure_msl&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,wind_direction_10m_dominant`;
  const auto = `${recent ? 'https://api.open-meteo.com/v1/forecast' : 'https://archive-api.open-meteo.com/v1/archive'}?${where}${vars}`;
  if (WX_MODEL === 'best_match') return getJson(auto);
  try {
    const host = recent ? 'https://api.open-meteo.com/v1/forecast' : 'https://historical-forecast-api.open-meteo.com/v1/forecast';
    const w = await getJson(`${host}?${where}${vars}&models=${WX_MODEL}&cell_selection=sea`);
    if (w.hourly.temperature_2m.slice(24).some(v => v != null)) return w;
  } catch {}
  return getJson(auto);
}
async function fillWeather(d) {
  const date = `${d.slice(0,4)}-${d.slice(4,6)}-${d.slice(6)}`;
  const prev = new Date(Date.parse(date) - 86400000).toISOString().slice(0, 10);
  const recent = Date.now() - Date.parse(date) < 80 * 86400000;
  const rows = q("select * from tyoka where tyoka_date=? and yobi20='new' order by seq_no", [d]);
  const cache = {};
  for (const r of rows) {
    const pl = q('select pos from places where name=?', [r.tyoka_location])[0], port = ports().find(p => p.jp === r.tide_location);
    const at = latlon(pl?.pos || '') || (port && [port.lat, port.lon]);
    if (!at) continue;
    const where = `latitude=${at[0]}&longitude=${at[1]}&timezone=Asia%2FTokyo`;
    const w = cache[where] ||= await getWx(where, date, prev, recent);
    const sea = cache['s' + where] ||= await seaTemps(at, date, date).catch(() => () => null);
    const hour = +r.tyoka_tm.slice(0, 2), h = w.hourly, i = 24 + hour;
    if (h.temperature_2m[i] == null) throw Error('no data');
    db.run('update tyoka set kion=?, husoku=?, kazamuki=?, kaimen_kiatsu=?, yobi1=?, yobi18=? where seq_no=?',
      [fix1(h.temperature_2m[i]), fix1(h.wind_speed_10m[i]), dirName(h.wind_direction_10m[i]), fix1(h.pressure_msl[i]), sky(h.weather_code[i]), fix1(sea(date, hour)), r.seq_no]);
    const wind = h.wind_speed_10m.slice(24).reduce((a, b) => a + b, 0) / 24;
    db.run('update dairy set kion_max=?, kion_min=?, husoku=?, kazamuki=?, zenjitsu_kosuiryo=? where tyoka_date=? and kion_max is null',
      [fix1(w.daily.temperature_2m_max[1]), fix1(w.daily.temperature_2m_min[1]), fix1(wind), dirName(w.daily.wind_direction_10m_dominant[1]), fix1(w.daily.precipitation_sum[0]), d]);
  }
}
