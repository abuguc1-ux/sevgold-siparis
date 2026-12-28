'use strict';
const fs=require('node:fs'),path=require('node:path'),{DatabaseSync}=require('node:sqlite'),o=require('./ortak.js');
const saat=z=>new Date(z).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul',dateStyle:'short',timeStyle:'short'});
// Yedek klasörünü (veya tek bir günün .db dosyasını) bulur ve sağlam mı bakar.
function bul(g){g=String(g||'').trim().replace(/^"|"$/g,'');let dbf,foto;if(/\.db$/i.test(g)){dbf=g;foto=[path.join(path.dirname(g),'foto'),path.join(path.dirname(g),'..','veri','foto')].find(x=>fs.existsSync(x))}else{const k=[g,path.join(g,'veri'),path.join(g,'SiparisTakipYedek','veri')].find(x=>g&&fs.existsSync(path.join(x,'siparis.db')));if(!k)throw new Error('Seçilen klasörde yedek bulunamadı. "SiparisTakipYedek" klasörünü seç.');dbf=path.join(k,'siparis.db');foto=path.join(k,'foto')}
 if(!fs.existsSync(dbf))throw new Error('Yedek dosyası bulunamadı.');if(path.resolve(path.dirname(dbf))===path.resolve(o.VERI))throw new Error('Bu, programın şu an kullandığı klasör. Yedek klasörünü seç.');return{dbf,foto}}
function bak(g){const{dbf}=bul(g),d=new DatabaseSync(dbf,{readOnly:true});try{if(d.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw new Error('Yedek dosyası bozuk, başka bir günün yedeğini dene.');const l=d.prepare('SELECT yil,no,olusma FROM siparis ORDER BY id DESC LIMIT 1').get();return{siparis:d.prepare('SELECT COUNT(*) n FROM siparis').get().n,kullanici:d.prepare('SELECT COUNT(*) n FROM kullanici').get().n,son:l?`${l.no} / ${l.yil}, ${saat(l.olusma)}`:''}}finally{d.close()}}
// Program durmuşken çağrılır. Şu anki kayıtlar silinmez, ayrı klasöre taşınır.
function yukle(g,buyuk){bak(g);const{dbf,foto}=bul(g);if(buyuk&&!/^\d{1,7}$/.test(buyuk))throw new Error('Sipariş numarası yalnızca sayı olmalı.');const z=new Date().toISOString().slice(0,19).replace(/[T:]/g,'-'),gec=o.VERI+'-geliyor-'+z;let eski='',m='Yedek yerine kondu.';
 fs.mkdirSync(gec,{recursive:true});fs.copyFileSync(dbf,path.join(gec,'siparis.db'));if(foto&&fs.existsSync(foto))fs.cpSync(foto,path.join(gec,'foto'),{recursive:true});try{fs.copyFileSync(path.join(o.VERI,'adres.txt'),path.join(gec,'adres.txt'))}catch{}
 const d=new DatabaseSync(path.join(gec,'siparis.db'));if(buyuk){const y=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Istanbul'}).format(new Date()).slice(0,4);d.exec('CREATE TABLE IF NOT EXISTS ayar(k TEXT PRIMARY KEY,v TEXT NOT NULL)');d.prepare('INSERT INTO ayar VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run('enaz-'+y,buyuk)}
 const f=o.fotolar(d).filter(x=>!fs.existsSync(path.join(gec,'foto',x))).length;d.close();if(f)m+=`\n${f} fotoğraf yedekte yok.`;
 if(fs.existsSync(o.VERI)){eski=o.VERI+'-eski-'+z;fs.renameSync(o.VERI,eski)}try{fs.renameSync(gec,o.VERI)}catch(e){if(eski)fs.renameSync(eski,o.VERI);throw e}
 if(eski)m+='\nÖnceki kayıtlar: '+eski;return m}
module.exports={bak,yukle};
