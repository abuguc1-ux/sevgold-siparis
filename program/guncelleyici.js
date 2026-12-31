'use strict';
// Kendi kendine güncelleme. GitHub deposundaki yeni sürümü indirir, SHA-256 ile doğrular,
// mevcut sürümü yedekleyip uygular, sonra süreçten çıkar; servis.js yeni kodla başlatır.
// Yeni sürüm açılmazsa servis.js yedekten geri döndürür ve o sürümü "kötü" diye işaretler.
// Başlatıcı dosyalar (ortak.SABIT) buradan hiç değişmez; onlar yalnızca kurulum programıyla gelir.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), o = require('./ortak.js');

const SURUM = '20.20';                                 // bu kurulumun sürümü (her yayında artar)
const DEPO = process.env.SP_DEPO || 'abuguc1-ux/sevgold-siparis';
const DAL  = process.env.SP_DAL  || 'main';
const HAM  = process.env.SP_HAM  || `https://raw.githubusercontent.com/${DEPO}/${DAL}`;

const PROG = path.join(o.KUR, 'program');
const SURUMLER = path.join(o.VERI, 'surumler');       // önceki sürümlerin yedekleri
const ISARET = path.join(o.VERI, 'guncelleme.json');  // bekleyen güncelleme işareti (servis.js okur)
const KOTU = path.join(o.VERI, 'guncelleme-kotu.json'); // açılmadığı için geri alınan sürüm (servis.js yazar)
const LOG = path.join(o.VERI, 'guncelleme.log');
const SABIT = new Set(o.SABIT || ['servis.js', 'ortak.js', 'kurucu.js', 'tunel.js']);
const SAKLA = 10;                                     // en fazla bu kadar eski sürüm yedeği tutulur

const yaz = s => { try { if (fs.existsSync(LOG) && fs.statSync(LOG).size > 5e5) fs.renameSync(LOG, LOG + '.eski'); fs.appendFileSync(LOG, new Date().toISOString() + ' ' + s + '\n'); } catch {} };
let sonSatir = '', sonSatirZ = 0;                     // aynı uyarı dakikada bir tekrar yazılmasın (saatte bir yeter)
const yazSeyrek = s => { const n = Date.now(); if (s === sonSatir && n - sonSatirZ < 36e5) return; sonSatir = s; sonSatirZ = n; yaz(s); };
const kisa = e => String(e && (e.code || e.message) || e).slice(0, 120);
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const temizAd = a => typeof a === 'string' && /^[\w][\w.\-]*(\/[\w][\w.\-]*)*$/.test(a) && !a.includes('..');
const gecici = f => { const b = path.basename(f); return b.endsWith('.yeni') || b.startsWith('.gunc-deneme-'); };
const sil = f => { try { fs.rmSync(f, { recursive: true, force: true }); } catch {} };
function kiyas(a, b) { const x = String(a).split('.').map(n => +n || 0), y = String(b).split('.').map(n => +n || 0); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; } return 0; }
async function indir(u) { const r = await fetch(u, { signal: AbortSignal.timeout(30000), headers: { 'Cache-Control': 'no-cache' } }); if (!r.ok) throw new Error('HTTP ' + r.status); const b = Buffer.from(await r.arrayBuffer()); if (b.length > 8e6) throw new Error('dosya çok büyük: ' + u); return b; }
// Windows'ta virüs tarayıcı yeni yazılan dosyayı bir an tutabilir; birkaç kez dene.
async function adlandir(a, b) { for (let i = 0; ; i++) { try { fs.renameSync(a, b); return; } catch (e) { if (i >= 4 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e; await o.bekle(250 * (i + 1)); } } }

// Uzaktan bakınca ne durumda olduğu anlaşılsın diye (GET /api/surum).
const durum = { sonuc: 'bekliyor', yazma: null, son: 0, hedef: '' };
const bilgi = () => ({ surum: SURUM, gunc: { sonuc: durum.sonuc, yazma: durum.yazma, son: durum.son ? new Date(durum.son).toISOString() : null, ...(durum.hedef && durum.sonuc !== 'guncel' ? { hedef: durum.hedef } : {}) } });

// Program klasöründe dosya oluşturup var olanın üstüne yazabiliyor muyuz? (Hiçbir şeye dokunmadan dener.)
function yazabilir() {
  const a = path.join(PROG, '.gunc-deneme-' + process.pid), b = a + '.2';
  try { fs.writeFileSync(a, '1'); fs.writeFileSync(b, '2'); fs.renameSync(a, b); fs.rmSync(b); fs.closeSync(fs.openSync(path.join(PROG, 'server.js'), 'r+')); return true; }
  catch { sil(a); sil(b); return false; }
}
// Yarıda kalmış bir güncellemeden artan geçici dosyaları temizle.
function temizle(d = PROG) { try { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) temizle(f); else if (gecici(f)) sil(f); } } catch {} }
// Eski yedekleri buda: en yeni SAKLA tanesi kalır; onay bekleyen güncellemenin yedeğine dokunulmaz.
function buda() {
  try {
    let bekleyen = ''; try { const m = JSON.parse(fs.readFileSync(ISARET, 'utf8')); if (m && !m.onaylandi) bekleyen = m.snapshot || ''; } catch {}
    const l = fs.readdirSync(SURUMLER).map(d => path.join(SURUMLER, d)).filter(d => fs.statSync(d).isDirectory()).map(d => [fs.statSync(d).mtimeMs, d]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
    for (const d of l.slice(0, -SAKLA)) if (d !== bekleyen) sil(d);
  } catch {}
}

let calisiyor = false;
async function kontrol() {
  if (calisiyor) return 'mesgul'; calisiyor = true; durum.son = Date.now();
  let snap = '', uygulandi = false; const gecicler = [];
  try {
    let man;
    try { man = JSON.parse((await indir(HAM + '/surum.json?t=' + Date.now())).toString('utf8')); }
    catch (e) { yazSeyrek('Güncelleme deposuna ulaşılamadı: ' + kisa(e)); return durum.sonuc = 'ag'; }
    if (!man || typeof man.surum !== 'string' || !/^\d+(\.\d+){0,3}$/.test(man.surum) || !man.dosyalar || typeof man.dosyalar !== 'object') { yazSeyrek('Depodaki sürüm listesi bozuk.'); return durum.sonuc = 'liste'; }
    if (kiyas(man.surum, SURUM) <= 0) { durum.hedef = ''; return durum.sonuc = 'guncel'; }
    durum.hedef = man.surum;
    try { if (JSON.parse(fs.readFileSync(KOTU, 'utf8')).surum === man.surum) { yazSeyrek(`Sürüm ${man.surum} daha önce açılmadığı için geri alınmıştı; daha yeni bir sürüm bekleniyor.`); return durum.sonuc = 'kotu'; } } catch {}
    const adlar = Object.keys(man.dosyalar).filter(a => !SABIT.has(a));
    if (!adlar.length || adlar.length > 500) { yazSeyrek('Geçersiz liste.'); return durum.sonuc = 'liste'; }
    for (const ad of adlar) if (!temizAd(ad) || !/^[0-9a-f]{64}$/.test(String(man.dosyalar[ad]))) { yazSeyrek('Geçersiz dosya: ' + ad); return durum.sonuc = 'liste'; }

    // 0) Yazma izni yoksa hiç başlama (ne indir, ne yedek al)
    if (!(durum.yazma = yazabilir())) { yazSeyrek(`Yeni sürüm ${man.surum} var ama program klasörüne yazma izni yok. Güncel kurulum programını bir kez çalıştırmak gerekir.`); return durum.sonuc = 'izin'; }

    // 1) Değişen dosyaları indir ve doğrula — biri bile tutmazsa hiçbir şeye dokunma
    const yeni = [];
    for (const ad of adlar) {
      const beklenen = man.dosyalar[ad];
      try { if (sha(fs.readFileSync(path.join(PROG, ad))) === beklenen) continue; } catch {}   // zaten aynı
      let b; try { b = await indir(HAM + '/program/' + ad + '?s=' + beklenen.slice(0, 16)); } /* adres içeriğe bağlı: ara bellekten eski dosya gelemez */ catch (e) { yaz(`İndirilemedi: ${ad} (${kisa(e)})`); return durum.sonuc = 'ag'; }
      if (sha(b) !== beklenen) { yaz('Doğrulama BAŞARISIZ: ' + ad); return durum.sonuc = 'dogrulama'; }
      yeni.push([ad, b]);
    }
    if (!yeni.length) { yazSeyrek(`Sürüm ${man.surum} listesinde değişen dosya yok.`); return durum.sonuc = 'liste'; }
    yaz(`Yeni sürüm: ${SURUM} -> ${man.surum}, ${yeni.length} dosya değişiyor.`);

    // 2) Mevcut sürümü yedekle (geri dönüş için)
    snap = path.join(SURUMLER, `${SURUM}-${new Date().toISOString().slice(0, 19).replace(/\D/g, '')}`);
    fs.mkdirSync(SURUMLER, { recursive: true });
    fs.cpSync(PROG, snap, { recursive: true, filter: s => !gecici(s) });

    // 3) Önce hepsini geçici adla yaz; hepsi yazılabildiyse yerlerine geçir. Yarıda kalırsa eski hâline döndür.
    for (const [ad, b] of yeni) { const h = path.join(PROG, ad); fs.mkdirSync(path.dirname(h), { recursive: true }); gecicler.push(h + '.yeni'); fs.writeFileSync(h + '.yeni', b); }
    const gecen = [];
    try { for (const [ad] of yeni) { const h = path.join(PROG, ad); await adlandir(h + '.yeni', h); gecen.push(ad); } }
    catch (e) {
      let tam = true;
      for (const ad of gecen) { const h = path.join(PROG, ad), s = path.join(snap, ad); try { if (fs.existsSync(s)) fs.copyFileSync(s, h); else fs.rmSync(h, { force: true }); } catch { tam = false; } }
      if (!tam) { yaz('UYARI: eski dosyalar tam geri konamadı; yedek silinmedi: ' + snap); snap = ''; }
      throw e;
    }

    // 4) İşaret bırak (servis.js açılış sağlığını buna göre denetler), eski yedekleri buda, çık
    fs.writeFileSync(ISARET, JSON.stringify({ eski_surum: SURUM, yeni_surum: man.surum, snapshot: snap, zaman: Date.now(), onaylandi: false }));
    uygulandi = true; buda();
    yaz(`Uygulandı: ${man.surum}. Yeniden başlatılıyor.`);
    setTimeout(() => process.exit(0), 800);
    return durum.sonuc = 'uygulandi';
  } catch (e) {
    yaz('Güncelleme uygulanamadı, eski sürümle devam: ' + kisa(e));
    if (e && ['EPERM', 'EACCES', 'EROFS'].includes(e.code)) durum.yazma = false;
    return durum.sonuc = 'hata';
  } finally {
    if (!uygulandi) { for (const t of gecicler) sil(t); if (snap) sil(snap); }
    calisiyor = false;
  }
}

// Sağlıklı açılıştan sonra bekleyen güncellemeyi onayla (artık geri dönülmez)
function onayla() {
  try { const m = JSON.parse(fs.readFileSync(ISARET, 'utf8')); if (m && !m.onaylandi) { m.onaylandi = true; fs.writeFileSync(ISARET, JSON.stringify(m)); yaz(`Sürüm ${m.yeni_surum} sağlıklı, onaylandı.`); } } catch {}
}

function basla() {
  const sn = +process.env.SP_ONAY_SN || 45, dk = +process.env.SP_KONTROL_SN || 60, hata = +process.env.SP_HATA_SN || 600;
  temizle(); durum.yazma = yazabilir(); buda();
  yaz(`Güncelleyici açık: sürüm ${SURUM}, program klasörüne yazma izni ${durum.yazma ? 'var' : 'YOK'}.`);
  setTimeout(onayla, sn * 1000);                       // bu kadar ayakta kalırsa güncelleme sağlıklı
  // Olağan durumda dakikada bir bakar; uygulanamayan bir güncellemeyi 10 dakikada bir yeniden dener.
  const dong = () => kontrol().catch(() => 'hata').then(r => setTimeout(dong, (['izin', 'dogrulama', 'hata', 'liste', 'kotu'].includes(r) ? hata : dk) * 1000));
  setTimeout(dong, dk * 1000);                         // ilk kontrol gecikmeli, sonra periyodik
}

module.exports = { basla, kontrol, onayla, kiyas, bilgi, yazabilir, SURUM };
