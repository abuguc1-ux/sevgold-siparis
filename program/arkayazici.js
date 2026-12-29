'use strict';
// Arka plan yazıcısı. Telefondan gönderilen kağıtları sunucudaki hizmetin kendisi basar:
// ekranda program penceresi açık olmasa, oturum kilitli ya da kapalı olsa da çalışır.
//  1) Görünmez tarayıcı (Microsoft Edge ya da Chrome, --headless) kağıdı programın kendi sayfasından (/?bas=...) resme çevirir.
//  2) Windows PowerShell o resmi seçili yazıcıya A4 olarak gönderir. Belge adı eskisi gibi "... yzNN" olur; Windows yazıcı sırası aynı yolla izlenir.
// Adımlardan biri çalışmazsa kağıt sıraya geri bırakılır ve eski yol (ortak bilgisayardaki açık pencere) devreye girer.
// Dışarıya hiçbir şey göndermez; tarayıcı yalnızca bu bilgisayardaki programın adresini (127.0.0.1) açar.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), { spawn, execFile } = require('node:child_process');

const BEKLE = +process.env.YAZICI_BEKLE_MS || 2e4;   // hazır değilken yeniden denetleme aralığı (her başarısızlıkta iki katına çıkar, en çok 5 dk)
const SURE = +process.env.YAZICI_TARAYICI_MS || 25e3; // bir sayfayı resme çevirmek için tanınan süre (olağan: 2-3 sn)
const OLCEK = 3.125;                       // 96 dpi x 3.125 = 300 dpi (A4: 2480 x 3508 nokta)
const A4 = 210 / 297;
// Kağıt basmayan "yazıcılar": bunlar kendiliğinden seçilmez (yönetici isterse elle seçebilir).
const SANAL = /pdf|xps|onenote|fax|faks|send ?to|anydesk|teamviewer|rustdesk|document writer|portprompt|nul:|file:/i;

// PowerShell betikleri tek satırdır ve çift tırnak içermez (komut satırına olduğu gibi verilir). Değişkenler ortam değişkeniyle gider.
const PS_BAS_ = "$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.Encoding]::UTF8;";
const PS_LISTE = PS_BAS_ + "ConvertTo-Json -Compress -InputObject @(Get-CimInstance Win32_Printer|ForEach-Object{[pscustomobject]@{ad=[string]$_.Name;port=[string]$_.PortName;surucu=[string]$_.DriverName;ag=[bool]$_.Network}})";
const PS_GECERLI = PS_BAS_ + "Add-Type -AssemblyName System.Drawing;$p=New-Object System.Drawing.Printing.PrinterSettings;$p.PrinterName=$env:SP_YAZICI;if($p.IsValid){'GECERLI'}else{'GECERSIZ'}";
// Resmin kağıda denk gelen bölümünü (SP_KES: x,y,en,boy nokta) kağıdın tamamına yayar; yazıcının basamadığı kenar payı kadar geri çekilir ki ölçü kaymasın.
const PS_YAZDIR = PS_BAS_ + [
  "Add-Type -AssemblyName System.Drawing",
  "$k=@($env:SP_KES -split ','|ForEach-Object{[int]$_})",
  "$img=[System.Drawing.Image]::FromFile($env:SP_DOSYA)",
  "try{" + [
    "if($img.Width -lt ($k[0]+$k[2]) -or $img.Height -lt ($k[1]+$k[3])){throw ('RESIM_KUCUK '+$img.Width+'x'+$img.Height)}",
    "$pd=New-Object System.Drawing.Printing.PrintDocument",
    "$pd.PrinterSettings.PrinterName=$env:SP_YAZICI",
    "if(-not $pd.PrinterSettings.IsValid){throw 'YAZICI_YOK'}",
    "$pd.DocumentName=$env:SP_BELGE",
    "$pd.PrintController=New-Object System.Drawing.Printing.StandardPrintController",
    "foreach($s in $pd.PrinterSettings.PaperSizes){if($s.Kind -eq [System.Drawing.Printing.PaperKind]::A4){$pd.DefaultPageSettings.PaperSize=$s;break}}",
    "$pd.DefaultPageSettings.Landscape=$false",
    "$pd.OriginAtMargins=$false",
    "$pd.add_PrintPage({param($g0,$e);$g=$e.Graphics;$g.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic;$b=$e.PageBounds;" +
      "$h=[System.Drawing.RectangleF]::new([single](0-$e.PageSettings.HardMarginX),[single](0-$e.PageSettings.HardMarginY),[single]$b.Width,[single]$b.Height);" +
      "$sr=[System.Drawing.RectangleF]::new([single]$k[0],[single]$k[1],[single]$k[2],[single]$k[3]);" +
      "$g.DrawImage($img,$h,$sr,[System.Drawing.GraphicsUnit]::Pixel);$e.HasMorePages=$false})",
    "$pd.Print()",
    "'BASILDI'"].join(';') + "}finally{$img.Dispose()}"].join(';');

const MESAJ = {
  desteksiz: 'Arka planda basma yalnızca Windows sunucuda çalışır.',
  kapali: 'Arka planda basma kapalı. Kağıtlar ortak bilgisayardaki açık pencereden basılır.',
  hazirlaniyor: 'Arka plan yazıcısı hazırlanıyor...',
  'tarayici-yok': 'Sunucu bilgisayarında Microsoft Edge ya da Google Chrome bulunamadı.',
  'yazici-hata': 'Yazıcı listesi okunamadı.',
  'yazici-yok': 'Sunucu bilgisayarında kağıt basan bir yazıcı bulunamadı.',
  'yazici-sec': 'Sunucu bilgisayarında birden fazla yazıcı var. Hangisine basılacağını seç.',
  'tarayici-hata': 'Kağıt arka planda hazırlanamadı.',
  'bas-hata': 'Kağıt yazıcıya gönderilemedi.',
};

module.exports = function kur({ VERI, PORT, WIN, ps, ayar, ayarYaz, isAl, isCanli, isBitti, isBirak, log }) {
  const KLASOR = path.join(VERI, 'yazici');
  const S = { durum: WIN ? 'hazirlaniyor' : 'desteksiz', ek: '', tarayici: '', yazici: '', liste: [], son: 0, sinandi: 0, hata: 0 };
  const isler = new Map();                 // jeton -> { veri, rapor, zaman }
  const uyku = ms => new Promise(r => setTimeout(r, ms));
  const sil = f => { try { fs.rmSync(f, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch {} };
  const kisa = e => String(e && (e.message || e) || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  const acik = () => WIN && ayar('yz_arka') !== '0';
  const hazir = () => S.durum === 'hazir';
  const koy = (d, ek = '') => { if (S.durum !== d || S.ek !== ek) log(`Arka plan yazıcısı: ${d}${ek ? ' — ' + ek : ''}`); S.durum = d; S.ek = ek; };

  function tarayiciBul() {
    if (process.env.YAZICI_TARAYICI) return fs.existsSync(process.env.YAZICI_TARAYICI) ? process.env.YAZICI_TARAYICI : '';
    if (process.platform !== 'win32') return '';
    const kok = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.ProgramW6432, 'C:\\Program Files (x86)', 'C:\\Program Files'].filter(Boolean);
    for (const alt of ['Microsoft\\Edge\\Application\\msedge.exe', 'Google\\Chrome\\Application\\chrome.exe'])
      for (const k of [...new Set(kok)]) { const f = path.join(k, alt); try { if (fs.statSync(f).isFile()) return f; } catch {} }
    return '';
  }
  // Tarayıcıyı çalıştırır; süre dolarsa alt süreçleriyle birlikte kapatır (görünmez tarayıcı çok seyrek de olsa takılabiliyor; takılırsa iş yeniden denenir).
  const calistir = (dosya, arg, sure) => new Promise(r => {
    let cikti = '', bitti = false, zaman = false; const win = process.platform === 'win32';
    const son = e => { if (bitti) return; bitti = true; clearTimeout(z); r({ e, cikti }); };
    let p; try { p = spawn(dosya, arg, { windowsHide: true, detached: !win, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { return r({ e, cikti }); }
    const ekle = d => { if (cikti.length < 2e5) cikti += d; }; p.stdout.on('data', ekle); p.stderr.on('data', ekle);
    const z = setTimeout(() => { zaman = true; try { if (win) execFile('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true }, () => {}); else process.kill(-p.pid, 'SIGKILL'); } catch {} try { p.kill('SIGKILL'); } catch {} setTimeout(() => son({ killed: true, code: null }), 1500); }, sure);
    p.on('error', e => son(e)); p.on('close', k => son(zaman ? { killed: true, code: k } : k ? { killed: false, code: k } : null));
  });

  // Görünmez tarayıcıyla bir sayfayı resme çevirir. Sayfa hazır olunca kendi ölçülerini /api/bas/<jeton> adresine bildirir.
  // Tarayıcı ekran resmini sayfa "yüklendi" olunca alır; sayfa, kağıt hazır olana kadar yanıtı bekletilen küçük bir resim isteğiyle (/api/bas/<jeton>/bekle) yüklenmeyi kendisi tutar.
  async function resimle(jeton, sayfa, png) {
    const is = isler.get(jeton); is.rapor = null; is.bekleyen = []; sil(png);
    const profil = path.join(KLASOR, 'p-' + crypto.randomBytes(6).toString('hex'));
    let ek = []; try { ek = JSON.parse(process.env.YAZICI_TARAYICI_EK || '[]'); } catch {}
    const arg = ['--headless', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-background-networking',
      '--disable-component-update', '--disable-default-apps', '--no-proxy-server', '--hide-scrollbars', '--mute-audio',
      '--force-device-scale-factor=' + OLCEK, '--window-size=900,1250', '--user-data-dir=' + profil, '--timeout=20000', ...ek,
      '--screenshot=' + png, `http://127.0.0.1:${PORT}/?bas=${jeton}&s=${sayfa}`];
    const r = await calistir(S.tarayici, arg, SURE);
    sil(profil);
    const rp = is.rapor; let boy = 0; try { boy = fs.statSync(png).size; } catch {}
    if (!rp) throw Object.assign(new Error('Tarayıcı sayfayı açamadı' + (r.e ? ` (${r.e.killed ? 'zaman aşımı' : 'çıkış ' + (r.e.code ?? '?')})` : '') + (r.cikti ? ': ' + kisa(r.cikti.split(/\r?\n/).filter(x => /error|denied|failed|cannot/i.test(x)).slice(-2).join(' | ')) : '')), { hizli: !r.e });
    if (!rp.ok) throw new Error('Sayfa hazırlanamadı: ' + kisa(rp.hata));
    if (boy < 3000) throw new Error('Tarayıcı resim üretmedi' + (r.e ? ` (${r.e.killed ? 'zaman aşımı' : 'çıkış ' + (r.e.code ?? '?')})` : ''));
    const d = +rp.dpr, k = [rp.x, rp.y, rp.w, rp.h].map(v => Math.round(+v * d));
    if (!(d >= 1 && d <= 8) || k.some(v => !Number.isFinite(v) || v < 0 || v > 4e4) || k[2] < 600 || Math.abs(k[2] / k[3] - A4) > .02) throw new Error('Sayfa ölçüsü beklenmedik: ' + JSON.stringify(rp).slice(0, 120));
    return { kes: k.join(), sayfalar: Math.max(1, Math.min(60, +rp.sayfalar || 1)), sigmadi: !!rp.sigmadi };
  }
  async function yazdir(png, kes, belge) {
    const c = (await ps(PS_YAZDIR, { SP_DOSYA: png, SP_KES: kes, SP_YAZICI: S.yazici, SP_BELGE: belge }, 9e4)).trim();
    if (!/BASILDI\s*$/.test(c)) throw new Error('Yazıcı yanıt vermedi: ' + kisa(c));
  }

  // Tarayıcı ve yazıcı kullanılabilir mi? Sonucu S'e yazar. Sık çağrılabilir; gerçek denetim seyrek yapılır.
  let hazirlik = null;
  function hazirla(zorla) {
    if (hazirlik) return hazirlik;
    if (!zorla && Date.now() - S.son < (hazir() || S.durum === 'kapali' ? 3e5 : Math.min(3e5, BEKLE * 2 ** Math.min(S.hata, 4)))) return Promise.resolve();
    return hazirlik = (async () => {
      try {
        S.son = Date.now();
        if (!WIN) return;
        // Yazıcı listesi her durumda okunur: ayar ekranı kapalıyken de seçenekleri gösterebilsin.
        let liste = null, lhata = '';
        try { const j = JSON.parse((await ps(PS_LISTE)).trim() || '[]'); liste = (Array.isArray(j) ? j : [j]).filter(x => x && typeof x.ad === 'string' && x.ad).map(x => ({ ad: x.ad, sanal: SANAL.test(`${x.ad} ${x.port || ''} ${x.surucu || ''}`) })); }
        catch (e) { lhata = kisa(e); }
        if (liste) S.liste = liste;
        if (!acik()) return koy('kapali');
        S.tarayici = tarayiciBul();
        if (!S.tarayici) { S.hata++; return koy('tarayici-yok'); }
        if (!liste) { S.hata++; return koy('yazici-hata', lhata); }
        const secili = ayar('yz_yazici') || '', aday = liste.filter(x => !x.sanal);
        let ad = '';
        if (secili) { if (!liste.some(x => x.ad === secili)) { S.hata++; S.yazici = ''; return koy('yazici-yok', `Seçili yazıcı bu bilgisayarda bulunamadı: ${secili}.`); } ad = secili; }
        else if (aday.length === 1) ad = aday[0].ad;
        else { S.hata++; S.yazici = ''; return koy(aday.length ? 'yazici-sec' : 'yazici-yok'); }
        if (ad !== S.yazici || zorla) {
          let g = ''; try { g = (await ps(PS_GECERLI, { SP_YAZICI: ad })).trim(); } catch (e) { S.hata++; S.yazici = ''; return koy('yazici-hata', kisa(e)); }
          if (!/GECERLI\s*$/.test(g)) { S.hata++; S.yazici = ''; return koy('yazici-yok', `Yazıcı kullanılamıyor: ${ad}.`); }
          S.yazici = ad;
        }
        // Tarayıcı bu hesapla çalışıyor mu? Kağıt basmadan, boş bir sınama sayfasını resme çevirerek bakılır.
        if (zorla || !S.sinandi || Date.now() - S.sinandi > 216e5 || S.durum === 'tarayici-hata') {
          const jeton = crypto.randomBytes(24).toString('hex'), png = path.join(KLASOR, 'sinama.png');
          isler.set(jeton, { veri: { tur: 'sinama' }, rapor: null, zaman: Date.now() });
          try { fs.mkdirSync(KLASOR, { recursive: true }); await resimle(jeton, 1, png); S.sinandi = Date.now(); }
          catch (e) { S.hata++; S.sinandi = 0; return koy('tarayici-hata', kisa(e)); }
          finally { isler.delete(jeton); sil(png); }
        }
        S.hata = 0; koy('hazir');
      } catch (e) { S.hata++; koy('yazici-hata', kisa(e)); }
      finally { hazirlik = null; }
    })();
  }

  async function bas(is) {
    const jeton = crypto.randomBytes(24).toString('hex'), dosya = s => path.join(KLASOR, `is-${is.id}-${s}.png`), dosyalar = [];
    isler.set(jeton, { veri: is, rapor: null, zaman: Date.now() });
    let adim = 'tarayici-hata', t1 = 0; const t0 = Date.now();
    try {
      fs.mkdirSync(KLASOR, { recursive: true });
      let ilk;
      for (let d = 0; ; d++) {                       // kağıdı hazırlamak yeniden denenir (tarayıcı o an güncelleniyor ya da meşgul olabilir)
        try { ilk = await resimle(jeton, 1, dosya(1)); break; }
        catch (e) { if (d >= (e.hizli ? 2 : 1)) throw e; log('Arka plan yazıcısı: kağıt hazırlanamadı, yeniden denenecek — ' + kisa(e)); await uyku(e.hizli ? 700 : 8e3); isCanli(is.id); }
      }
      dosyalar.push([dosya(1), ilk.kes]);
      for (let s = 2; s <= ilk.sayfalar; s++) { isCanli(is.id); const r = await resimle(jeton, s, dosya(s)); dosyalar.push([dosya(s), r.kes]); }
      adim = 'bas-hata'; t1 = Date.now();
      for (const [i, [f, kes]] of dosyalar.entries()) { isCanli(is.id); await yazdir(f, kes, dosyalar.length > 1 ? `${is.belge} s${i + 1}` : is.belge); }
      isBitti(is.id);
      log(`Arka plan yazıcısı: ${is.belge} basıldı (${dosyalar.length} sayfa, hazırlama ${((t1 - t0) / 1000).toFixed(1)} sn, yazıcıya gönderme ${((Date.now() - t1) / 1000).toFixed(1)} sn)`);
      return true;
    } catch (e) {
      const m = kisa(e);
      S.hata++; S.son = Date.now(); if (adim === 'tarayici-hata') S.sinandi = 0;
      koy(/YAZICI_YOK/.test(m) ? 'yazici-yok' : adim, /YAZICI_YOK/.test(m) ? `Yazıcı kullanılamıyor: ${S.yazici}.` : m);
      if (/YAZICI_YOK/.test(m)) S.yazici = '';
      isBirak(is.id, mesaj());
      return false;
    } finally { isler.delete(jeton); for (let s = 1; s <= 60 && (s <= dosyalar.length + 1); s++) sil(dosya(s)); }
  }

  let mesgul = false, tekrar = false;
  async function calis() {
    if (mesgul) { tekrar = true; return; }
    mesgul = true;
    try {
      do {
        tekrar = false;
        await hazirla();
        while (hazir() && acik()) { const is = isAl(); if (!is) break; await bas(is); }
      } while (tekrar);
    } catch (e) { log('Arka plan yazıcısı beklenmedik hata: ' + kisa(e)); }
    finally { mesgul = false; }
  }
  const durt = () => { if (WIN) setImmediate(calis); };
  const mesaj = () => S.durum === 'hazir' ? `Arka planda basılıyor: ${S.yazici}` : S.durum === 'yazici-yok' && S.ek ? S.ek : (MESAJ[S.durum] || S.durum) + (S.ek ? ' ' + S.ek : '');

  if (WIN) {
    try { for (const f of fs.readdirSync(KLASOR)) sil(path.join(KLASOR, f)); } catch {}   // önceki çalışmadan artanlar
    setTimeout(calis, +process.env.YAZICI_ILK_MS || 4000).unref();
    setInterval(calis, 15e3).unref();
  }

  return {
    durt, hazir, acik, mesaj,
    ozet: () => S.durum,                                                    // GET /api/surum: yalnızca durum kodu
    bilgi: () => ({ destek: WIN, acik: acik(), durum: S.durum, mesaj: mesaj(), secili: ayar('yz_yazici') || '', kullanilan: S.yazici, liste: S.liste }),
    yenile: zorla => { S.son = zorla ? 0 : S.son; return hazirla(zorla).then(() => { durt(); }); },
    ayarla({ ac, yazici }) {
      if (typeof ac === 'boolean') ayarYaz('yz_arka', ac ? '1' : '0');
      if (typeof yazici === 'string') { if (yazici && !S.liste.some(x => x.ad === yazici)) throw new Error('Bu yazıcı listede yok.'); ayarYaz('yz_yazici', yazici); }
      S.hata = 0;
    },
    // Görünmez tarayıcının açtığı sayfa: jetonla işini alır, hazır olunca ölçüsünü bildirir. Jeton tek işe özeldir ve iş bitince geçersizdir.
    sayfa: jeton => { const i = isler.get(jeton); return i ? i.veri : null; },
    rapor: (jeton, b) => { const i = isler.get(jeton); if (!i) return false; i.rapor = b && typeof b === 'object' ? b : { ok: false, hata: 'boş yanıt' }; for (const f of i.bekleyen || []) f(); i.bekleyen = []; return true; },
    // Sayfa hazır olana (ölçüsünü bildirene) kadar bekletilen istek; en çok 15 sn.
    bekle: jeton => new Promise(r => { const i = isler.get(jeton); if (!i) return r(false); if (i.rapor) return r(true); (i.bekleyen ||= []).push(() => r(true)); setTimeout(() => r(true), 15e3); }),
  };
};
