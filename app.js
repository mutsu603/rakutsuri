let SQL, db, shown = 30, listY = 0, urls = [];
const main = document.getElementById('main');
const esc = s => String(s ?? '').replace(/\s*[)\]]$/, '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const say = s => main.innerHTML = `<p class="msg">${s}</p>`;
const q = (sql, p = []) => { const st = db.prepare(sql); st.bind(p); const a = []; while (st.step()) a.push(st.getAsObject()); st.free(); return a; };
const img = b => { if (!b || !b.length) return ''; const u = URL.createObjectURL(new Blob([b], {type:'image/jpeg'})); urls.push(u); return `<img src="${u}" alt="釣果の写真">`; };
const ymd = d => `${d.slice(0,4)}/${d.slice(4,6)}/${d.slice(6)}`;
const hm = t => t ? `${t.slice(0,2)}:${t.slice(2)}` : '';
const old = d => d ? ` (旧暦 ${d.slice(4,6)}/${d.slice(6)})` : '';

// 端末内への保存（IndexedDB）
function store(mode, fn) {
  return new Promise((ok, ng) => {
    const o = indexedDB.open('rakutsuri', 1);
    o.onupgradeneeded = () => o.result.createObjectStore('f');
    o.onerror = () => ng(o.error);
    o.onsuccess = () => {
      const tx = o.result.transaction('f', mode), r = fn(tx.objectStore('f'));
      tx.oncomplete = () => ok(r.result); tx.onabort = () => ng(tx.error);
    };
  });
}

function chart(tide, times, big) {
  if (!tide) return '';
  const hit = new Set(times.filter(Boolean).map(t => +t.slice(0,2)));
  let s = '';
  for (let h = 0; h < 24; h++) {
    const v = parseInt(tide.substr(h*3, 3), 10), y = 100 - Math.max(v,0)/400*100;
    s += `<rect x="${h*10+1}" y="${v < 0 ? 100 : y}" width="8" height="${Math.abs(v)/4}" fill="${hit.has(h) ? '#ff0a43' : '#4387e8'}"/>`;
    if (big && h % 3 === 0) s += `<text x="${h*10+2}" y="128" font-size="9">${h}</text>`;
    if (big && hit.has(h)) s += `<text x="${h*10+5}" y="${y-3}" font-size="9" text-anchor="middle">${v}</text>`;
  }
  return `<svg viewBox="0 -10 240 ${big ? 142 : 125}" role="img" aria-label="潮位グラフ">${s}</svg>`;
}

// 釣り場に設定した港があれば、その港で計算した潮位を使う
let tideCache = {};
function tideOf(r) {
  const place = q('select pos, port from places where name=?', [r.tyoka_location])[0], set = place?.port;
  if (set === '@') {
    const k = r.tyoka_date + place.pos, m = modelPort(latlon(place.pos));
    if (!m) return {tide: r.tide_value, name: r.tide_location};
    tideCache[k] ||= hourly(m, [m], r.tyoka_date);
    return {tide: tideCache[k], name: `潮汐モデル NAO.99Jb（国立天文台）の推計、格子まで約${m.km}km`};
  }
  const all = set && set !== r.tide_location ? ports() : null;
  const port = all?.find(p => p.jp === set);
  if (!port) return {tide: r.tide_value, name: r.tide_location};
  const k = r.tyoka_date + set;
  tideCache[k] ||= hourly(port, all, r.tyoka_date);
  return {tide: tideCache[k], name: set};
}
const hourly = (port, all, d) => { const t0 = Date.parse(`${d.slice(0,4)}-${d.slice(4,6)}-${d.slice(6)}T00:00:00+09:00`), c = TideLib.calcFor(port, all); return Array.from({length: 24}, (_, h) => String(Math.max(-99, Math.round(c.height(t0 + h * 3600000)))).padStart(3)).join(''); };
const range = a => { const n = a.map(parseFloat).filter(Number.isFinite); if (!n.length) return ''; const lo = Math.min(...n).toFixed(1), hi = Math.max(...n).toFixed(1); return lo === hi ? lo : `${lo}～${hi}`; };

function list() {
  const days = q('select distinct tyoka_date d from tyoka order by d desc');
  main.innerHTML = days.slice(0, shown).map(({d}) => {
    const rows = q('select tyoka_date,tide_location,kion,husoku,kazamuki,tyoka_tm,tyoka_location,gyosyu,fish_count,pic_image_sub,tide_value,tide_kbn,yobi5,yobi18 from tyoka where tyoka_date=? order by tyoka_tm', [d]);
    const w = q('select * from dairy where tyoka_date=?', [d])[0] || {};
    const places = {};
    const temp = range(rows.map(r => r.kion)) || range([w.kion_min, w.kion_max]);
    const sst = range(rows.map(r => r.yobi18));
    const wind = range(rows.map(r => r.husoku)) || range([w.husoku]);
    const dirs = [...new Set(rows.map(r => (r.kazamuki || '').replace(/\s*[)\]]$/, '')).filter(Boolean))].join('・') || w.kazamuki;
    rows.forEach(r => { const p = places[r.tyoka_location || '場所未設定'] ||= {}; const f = r.gyosyu || '魚種未設定'; p[f] = (p[f] || 0) + (r.fish_count || 0); });
    return `<a class="day" href="#${d}"><div class="head"><div class="date">${ymd(d)}</div>
      <div ${temp ? '' : 'hidden'}><div class="t">気温 ${temp}℃</div><div class="w">風 ${esc(dirs)} ${wind}m/s</div><div class="r">前日雨 ${esc(w.zenjitsu_kosuiryo || '--')}mm</div>${sst ? `<div class="r">海水温 ${sst}℃</div>` : ''}</div>
      <div><div class="r">${esc(rows[0].tide_kbn)}${old(rows[0].yobi5)}</div>${chart(tideOf(rows[0]).tide, rows.map(r => r.tyoka_tm))}</div></div>
      ${Object.entries(places).map(([p, f]) => `<div class="sum">${esc(p)}：${Object.entries(f).map(([n, c]) => `${esc(n)} ${c}`).join('、')}</div>`).join('')}
      <div class="pics">${rows.map(r => img(r.pic_image_sub)).join('')}${q('select thumb from photos where tyoka_date=?', [d]).map(x => img(x.thumb)).join('')}</div></a>`;
  }).join('') + (days.length > shown ? '<button class="more" id="more">前を読み込む</button>' : '');
  const m = document.getElementById('more');
  if (m) m.onclick = () => { listY = scrollY; shown += 30; render(); };
}

function detail(d) {
  const rows = q('select * from tyoka where tyoka_date=? order by tyoka_tm, seq_no', [d]);
  if (!rows.length) return say('この日の記録はありません。');
  const places = [...new Set(rows.map(r => r.tyoka_location))];
  const blocks = new Map();
  for (const r of rows) {
    const k = r.yobi19 || JSON.stringify([r.tyoka_tm, r.tyoka_location, r.tide_location, r.gyosyu, r.lure, r.shikake, r.esa, r.yobi7, r.yobi8, r.yobi9, r.memo]);
    blocks.has(k) ? blocks.get(k).push(r) : blocks.set(k, [r]);
  }
  main.innerHTML = places.map(p => { const a = rows.filter(r => r.tyoka_location === p), t = tideOf(a[0]); return `<div class="big"><b>${esc(p || '場所未設定')}の潮位</b>　${esc(a[0].tide_kbn)}${old(a[0].yobi5)}<br><small>計算の元：${esc(t.name)}</small>${chart(t.tide, a.map(r => r.tyoka_tm), true)}</div>`; }).join('') +
    q('select place,image from photos where tyoka_date=?', [d]).map(x => `<section class="card"><b>${esc(x.place)}</b>${img(x.image)}</section>`).join('') +
    [...blocks.values()].map(a => { const r = a[0]; return `<section class="card"><div class="head"><div><div class="date">${hm(r.tyoka_tm)}</div><div class="r">${esc(r.tyoka_location)}</div></div>
      <div><div class="t">気温 ${esc(r.kion)}℃ ${esc(r.yobi1)}</div><div class="r">潮位 ${parseInt(tideOf(r).tide.substr(+r.tyoka_tm.slice(0,2) * 3, 3), 10)}cm${r.yobi18 ? '　海水温 ' + esc(r.yobi18) + '℃' : ''}</div><div class="w">風 ${esc(r.kazamuki)} ${esc(r.husoku)}m/s</div></div></div>
      ${a.flatMap(x => [x.pic_image, x.blob1, x.blob2, x.blob3]).map(img).join('')}
      <dl>${[['魚種',r.gyosyu],['サイズ・数',a.map(x => `${x.fish_size ? x.fish_size + 'cm' : 'サイズ未入力'} × ${x.fish_count}`).join('、')],['ルアー',r.lure],['仕掛け',r.shikake],['エサ',r.esa],['その他1',r.yobi7],['その他2',r.yobi8],['その他3',r.yobi9],['メモ',r.memo],['海面気圧',r.kaimen_kiatsu && r.kaimen_kiatsu+'hPa']]
        .filter(x => x[1]).map(x => `<dt>${x[0]}</dt><dd>${x[0] === 'メモ' ? mapLinks(esc(x[1])) : esc(x[1])}</dd>`).join('')}</dl><p class="acts"><button data-edit="${a.map(x => x.seq_no)}">編集</button> <button data-del="${a.map(x => x.seq_no)}">この記録を削除</button></p></section>`; }).join('') +
    (rows.some(r => r.yobi20 === 'new' && !r.kion) ? `<button class="more" data-wx="${d}">気象データを取得</button>` : '') +
    '<p class="msg"><a href="https://open-meteo.com/">Weather data by Open-Meteo.com</a></p>';
}

function render() {
  tideCache = {}; modelData = undefined;
  if (!db) return say('右上の「設定」→「データの復元」から、<br>.bak ファイルを選んでください。');
  urls.forEach(URL.revokeObjectURL); urls = [];
  const d = location.hash.slice(1);
  if (d.startsWith('edit=')) { document.getElementById('title').textContent = '‹ 戻る　編集'; scrollTo(0, 0); return editForm(d.slice(5).split(',').map(Number)); }
  editing = null;
  document.getElementById('icons').hidden = !!d && d !== 'tide';
  document.getElementById('menu').hidden = true;
  const extra = {tide: ['', tidePage], search: ['検索', searchPage], graph: ['グラフ', graphPage], rename: ['一括修正', renamePage], fishlog: ['My FishLog', fishLogPage]}[d];
  if (extra) { document.getElementById('title').textContent = extra[0] ? '‹ 戻る　' + extra[0] : '‹ 戻る'; extra[1](); return scrollTo(0, d === 'search' ? searchY : 0); }
  if (d === 'add' || d === 'ports') { document.getElementById('title').textContent = '‹ 戻る　' + (d === 'add' ? '新規登録' : '基準港'); scrollTo(0, 0); return d === 'add' ? addForm() : portPage(); }
  document.getElementById('title').classList.toggle('back', !!d);
  document.getElementById('title').textContent = d ? '‹ 戻る　' + ymd(d) : 'マイ釣記';
  if (d) { detail(d); scrollTo(0, 0); } else { list(); scrollTo(0, listY); }
}

function open(bytes) {
  const next = new SQL.Database(bytes);
  next.exec('select seq_no from tyoka limit 1; select seq_no from dairy limit 1');
  db = next; setup();
}

document.getElementById('title').onclick = () => { if (location.hash) history.back(); };
document.getElementById('file').onchange = async e => {
  const f = e.target.files[0];
  if (!f || !SQL || (db && !confirm('今のデータは、選んだファイルの内容に置き換わります。よろしいですか？'))) return;
  say('読み込んでいます…');
  try { const bytes = new Uint8Array(await f.arrayBuffer()); open(bytes); }
  catch { render(); return alert('マイ釣記のバックアップとして読めませんでした。.bak ファイルを選び直してください。'); }
  listY = 0; history.replaceState(null, '', location.pathname); render();
  try { await store('readwrite', s => s.put(f, 'backup')); navigator.storage?.persist?.(); }
  catch { alert('端末に保存できませんでした。次回もう一度読み込んでください。'); }
};
addEventListener('click', e => { if (e.target.closest('a.day')) listY = scrollY; });
addEventListener('hashchange', render);
history.scrollRestoration = 'manual';

(async () => {
  try {
    SQL = await initSqlJs({ locateFile: f => 'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/' + f });
    const saved = await store('readonly', s => s.get('backup'));
    if (saved) open(new Uint8Array(await saved.arrayBuffer()));
    render();
  } catch { say('起動できませんでした。通信できる状態で開き直してください。'); }
})();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');

// メモ内の「緯度, 経度」を地図へのリンクにする
function mapLinks(html) {
  return html.replace(/(-?\d{1,2}\.\d{4,}),\s*(-?\d{1,3}\.\d{4,})/g, '<a href="https://www.google.com/maps?q=$1,$2" target="_blank" rel="noopener">$1, $2（地図）</a>').replace(/\n/g, '<br>');
}
