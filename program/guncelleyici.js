'use strict';
// Kendi kendine güncelleme. GitHub deposundaki yeni sürümü indirir, SHA-256 ile doğrular,
// mevcut sürümü yedekleyip uygular, sonra süreçten çıkar; servis.js yeni kodla başlatır.
// Yeni sürüm açılmazsa servis.js yedekten geri döndürür (rollback). Sürüm numarası aşağıda.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), o = require('./ortak.js');

const SURUM = '20.8';                                 // bu kurulumun sürümü (her yayında artar)
const DEPO = process.env.SP_DEPO || 'abuguc1-ux/sevgold-siparis';
const DAL  = process.env.SP_DAL  || 'main';
const HAM  = process.env.SP_HAM  || `https://raw.githubusercontent.com/${DEPO}/${DAL}`;

const PROG = path.join(o.KUR, 'program');
const SURUMLER = path.join(o.VERI, 'surumler');       // önceki sürümlerin yedekleri
const ISARET = path.join(o.VERI, 'guncelleme.json');  // bekleyen güncelleme işareti (servis.js okur)
const LOG = path.join(o.VERI, 'guncelleme.log');

const yaz = s => { try { if (fs.existsSync(LOG) && fs.statSync(LOG).size > 5e5) fs.renameSync(LOG, LOG + '.eski'); fs.appendFileSync(LOG, new Date().toISOString() + ' ' + s + '\n'); } catch {} };
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const temizAd = a => typeof a === 'string' && /^[\w][\w.\-]*(\/[\w][\w.\-]*)*$/.test(a) && !a.includes('..');
function kiyas(a, b) { const x = String(a).split('.').map(n => +n || 0), y = String(b).split('.').map(n => +n || 0); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; } return 0; }
async function indir(u) { const r = await fetch(u, { signal: AbortSignal.timeout(30000), headers: { 'Cache-Control': 'no-cache' } }); if (!r.ok) throw new Error('HTTP ' + r.status); const b = Buffer.from(await r.arrayBuffer()); if (b.length > 8e6) throw new Error('dosya çok büyük: ' + u); return b; }

let calisiyor = false;
async function kontrol() {
  if (calisiyor) return; calisiyor = true;
  try {
    let man;
    try { man = JSON.parse((await indir(HAM + '/surum.json?t=' + Date.now())).toString('utf8')); }
    catch { return; }                                 // ulaşılamadı / bozuk: sessizce geç
    if (!man || typeof man.surum !== 'string' || !man.dosyalar || typeof man.dosyalar !== 'object') return;
    if (kiyas(man.surum, SURUM) <= 0) return;          // yeni değil
    const adlar = Object.keys(man.dosyalar);
    if (!adlar.length || adlar.length > 500) { yaz('Geçersiz liste.'); return; }
    yaz(`Yeni sürüm: ${SURUM} -> ${man.surum}, indiriliyor (${adlar.length} dosya).`);

    // 1) Hepsini indir ve doğrula — biri bile tutmazsa hiçbir şeye dokunma
    const yeni = [];
    for (const ad of adlar) {
      const beklenen = man.dosyalar[ad];
      if (!temizAd(ad) || !/^[0-9a-f]{64}$/.test(String(beklenen))) { yaz('Geçersiz dosya: ' + ad); return; }
      const b = await indir(HAM + '/program/' + ad);
      if (sha(b) !== beklenen) { yaz('Doğrulama BAŞARISIZ: ' + ad); return; }
      yeni.push([ad, b]);
    }

    // 2) Mevcut sürümü yedekle (geri dönüş için)
    const snap = path.join(SURUMLER, `${SURUM}-${new Date().toISOString().slice(0, 19).replace(/\D/g, '')}`);
    fs.mkdirSync(SURUMLER, { recursive: true });
    fs.cpSync(PROG, snap, { recursive: true });

    // 3) Uygula (geçici dosyaya yazıp yeniden adlandır — yarım yazma olmasın)
    for (const [ad, b] of yeni) { const h = path.join(PROG, ad); fs.mkdirSync(path.dirname(h), { recursive: true }); const t = h + '.yeni'; fs.writeFileSync(t, b); fs.renameSync(t, h); }

    // 4) İşaret bırak (servis.js açılış sağlığını buna göre denetler), eski yedekleri buda, çık
    fs.writeFileSync(ISARET, JSON.stringify({ eski_surum: SURUM, yeni_surum: man.surum, snapshot: snap, zaman: Date.now(), onaylandi: false }));
    try { const l = fs.readdirSync(SURUMLER).filter(d => fs.statSync(path.join(SURUMLER, d)).isDirectory()).sort(); for (const d of l.slice(0, -10)) fs.rmSync(path.join(SURUMLER, d), { recursive: true, force: true }); } catch {}
    yaz(`Uygulandı: ${man.surum}. Yeniden başlatılıyor.`);
    setTimeout(() => process.exit(0), 800);
  } catch (e) { yaz('kontrol hatası: ' + (e && e.message || e)); }
  finally { calisiyor = false; }
}

// Sağlıklı açılıştan sonra bekleyen güncellemeyi onayla (artık geri dönülmez)
function onayla() {
  try { const m = JSON.parse(fs.readFileSync(ISARET, 'utf8')); if (m && !m.onaylandi) { m.onaylandi = true; fs.writeFileSync(ISARET, JSON.stringify(m)); yaz(`Sürüm ${m.yeni_surum} sağlıklı, onaylandı.`); } } catch {}
}

function basla() {
  const sn = +process.env.SP_ONAY_SN || 45, dk = +process.env.SP_KONTROL_SN || 60;
  setTimeout(onayla, sn * 1000);                       // bu kadar ayakta kalırsa güncelleme sağlıklı
  const dong = () => kontrol().finally(() => setTimeout(dong, dk * 1000));
  setTimeout(dong, dk * 1000);                         // ilk kontrol gecikmeli, sonra periyodik
}

module.exports = { basla, kontrol, onayla, kiyas, SURUM };
