// 過去の記録の空欄の前日雨量・海水温を、1度だけ自動で補完する（入力済みの値は変えない）
const iso = d => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
const dayBefore = d => new Date(Date.parse(iso(d)) - 864e5).toISOString().slice(0, 10);
const span = (a, b) => (Date.parse(iso(b)) - Date.parse(iso(a))) / 864e5;

async function rainOf(at, dates) {
  const cut = new Date(Date.now() - 80 * 864e5).toISOString().slice(0, 10), out = {};
  for (const [host, list] of [['archive-api.open-meteo.com/v1/archive', dates.filter(d => iso(d) < cut)], ['api.open-meteo.com/v1/forecast', dates.filter(d => iso(d) >= cut)]]) {
    if (!list.length) continue;
    const s = list.slice().sort(), j = await getJson(`https://${host}?latitude=${at[0]}&longitude=${at[1]}&timezone=Asia%2FTokyo&start_date=${dayBefore(s[0])}&end_date=${iso(s[s.length - 1])}&daily=precipitation_sum`);
    j.daily.time.forEach((t, i) => out[t] = j.daily.precipitation_sum[i]);
  }
  return out;
}

async function backfill() {
  const rows = q("select t.seq_no, t.tyoka_date d, t.tyoka_tm tm, t.tyoka_location loc, t.tide_location tl, ifnull(t.yobi18,'') sst, ifnull(w.zenjitsu_kosuiryo,'') rain from tyoka t left join dairy w on w.tyoka_date=t.tyoka_date")
    .filter(r => r.sst === '' || r.rain === '');
  const groups = {};
  for (const r of rows) {
    const pl = q('select pos from places where name=?', [r.loc])[0], port = ports().find(p => p.jp === r.tl);
    const at = latlon(pl?.pos || '') || (port && [port.lat, port.lon]);
    if (at) (groups[at.map(v => v.toFixed(2)).join()] ||= {at, rows: []}).rows.push(r);
  }
  let changed = 0, fail = 0;
  for (const {at, rows: rs} of Object.values(groups)) {
    try {
      const need = rs.filter(r => r.rain === '');
      if (need.length) {
        const mm = await rainOf(at, [...new Set(need.map(r => r.d))]);
        for (const r of need) {
          const v = mm[dayBefore(r.d)];
          if (v != null) { db.run("update dairy set zenjitsu_kosuiryo=? where tyoka_date=? and ifnull(zenjitsu_kosuiryo,'')=''", [fix1(v), r.d]); changed++; }
        }
      }
      const ds = [...new Set(rs.filter(r => r.sst === '').map(r => r.d))].sort();
      for (let i = 0, j; i < ds.length; i = j) {      // 長期間は40日ずつに分けて取得
        for (j = i; j < ds.length && span(ds[i], ds[j]) <= 40; j++);
        const sea = await seaTemps(at, iso(ds[i]), iso(ds[j - 1]));
        for (const r of rs.filter(x => x.sst === '' && ds.slice(i, j).includes(x.d))) {
          const t = sea(iso(r.d), +r.tm.slice(0, 2));
          if (t != null) { db.run("update tyoka set yobi18=? where seq_no=? and ifnull(yobi18,'')=''", [fix1(t), r.seq_no]); changed++; }
        }
      }
    } catch { fail++; }
  }
  return {changed, fail};
}

(function auto() {
  let done; try { done = localStorage.getItem('fillDone') === '1'; } catch { done = false; }
  if (done) return;
  const wait = setInterval(async () => {
    if (typeof db === 'undefined' || !db) return;
    clearInterval(wait);
    try {
      const {changed, fail} = await backfill();
      if (changed) { await persist(); render(); }
      if (!fail) localStorage.setItem('fillDone', '1');   // 通信に失敗したときだけ、次回開いたときにもう一度試す
    } catch {}
  }, 1500);
})();
