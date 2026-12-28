'use strict';
// Yapılan işlemleri hem veritabanına (yedeğe girsin diye) hem de yıllık metin dosyalarına yazar.
// yonetici-kayitlari-YIL.txt: yöneticilerin yaptıkları, kullanici-kayitlari-YIL.txt: diğer kullanıcıların yaptıkları
const fs=require('node:fs'),path=require('node:path');
const bicim=new Intl.DateTimeFormat('tr-TR',{timeZone:'Europe/Istanbul',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'}),gun=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Istanbul'});
const satir=r=>`${bicim.format(new Date(r.zaman))} | ${r.kim} | ${r.ne.replace(/\s*\n\s*/g,'; ')}\r\n`,yil=z=>gun.format(new Date(z)).slice(0,4);
const TUR={yonetici:'YÖNETİCİ KAYITLARI',kullanici:'KULLANICI KAYITLARI'},bas=t=>`\ufeff${TUR[t]} (tarih | kişi | işlem)\r\n\r\n`;
const dosya=(VERI,t,y)=>path.join(VERI,`${t}-kayitlari-${y}.txt`);
const metin=(db,t,y)=>bas(t)+db.prepare('SELECT zaman,kim,ne FROM islem_kayit WHERE tur=? ORDER BY id').all(t).filter(r=>yil(r.zaman)===String(y)).map(satir).join('');
const duz=s=>String(s).toLocaleLowerCase('tr').replace(/[ışçğüöâî]/g,c=>({'ı':'i','ş':'s','ç':'c','ğ':'g','ü':'u','ö':'o','â':'a','î':'i'})[c]);
module.exports={metin,TUR,duz,
hazirla(db,VERI){db.exec('CREATE TABLE IF NOT EXISTS islem_kayit(id INTEGER PRIMARY KEY,zaman TEXT NOT NULL,kid INTEGER,kim TEXT NOT NULL,tur TEXT NOT NULL,ne TEXT NOT NULL,sid INTEGER,konu TEXT NOT NULL DEFAULT \'yonetim\',ara TEXT NOT NULL DEFAULT \'\')');
 const k=db.prepare('PRAGMA table_info(islem_kayit)').all().map(x=>x.name);if(!k.includes('sid')){db.exec("ALTER TABLE islem_kayit ADD COLUMN sid INTEGER;ALTER TABLE islem_kayit ADD COLUMN konu TEXT NOT NULL DEFAULT 'yonetim';ALTER TABLE islem_kayit ADD COLUMN ara TEXT NOT NULL DEFAULT ''");for(const r of db.prepare('SELECT id,kim,ne FROM islem_kayit').all())db.prepare('UPDATE islem_kayit SET ara=?,konu=? WHERE id=?').run(duz(r.kim+' '+r.ne),/no'lu sipariş/.test(r.ne)?'siparis':/giriş|cihaz|çıkış|onay/i.test(r.ne)?'giris':'yonetim',r.id)}
 db.exec('CREATE INDEX IF NOT EXISTS ik1 ON islem_kayit(kid);CREATE INDEX IF NOT EXISTS ik2 ON islem_kayit(zaman);CREATE INDEX IF NOT EXISTS ik3 ON islem_kayit(sid)');
 for(const t in TUR){const m=db.prepare('SELECT MIN(zaman) a,MAX(zaman) b FROM islem_kayit WHERE tur=?').get(t);if(m.a)for(let y=+yil(m.a);y<=+yil(m.b);y++)if(!fs.existsSync(dosya(VERI,t,y)))try{fs.writeFileSync(dosya(VERI,t,y),metin(db,t,y))}catch{}}},
yaz(db,VERI,kisi,ne,zaman=new Date().toISOString(),{sid=null,konu='yonetim'}={}){const tur=kisi.rol==='yonetici'?'yonetici':'kullanici',r={zaman,kim:kisi.ad,ne};db.prepare('INSERT INTO islem_kayit(zaman,kid,kim,tur,ne,sid,konu,ara) VALUES(?,?,?,?,?,?,?,?)').run(zaman,kisi.id??null,kisi.ad,tur,ne,sid,sid?'siparis':konu,duz(kisi.ad+' '+ne));try{const f=dosya(VERI,tur,yil(zaman));if(!fs.existsSync(f))fs.writeFileSync(f,bas(tur));fs.appendFileSync(f,satir(r))}catch(e){console.error('Kayıt dosyasına yazılamadı:',e.message)}}};
