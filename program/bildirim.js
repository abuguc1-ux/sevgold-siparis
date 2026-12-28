'use strict';
// Telefona bildirim (Web Push). Mesaj, telefonun verdiği anahtarla şifrelenir; aradaki Google/Apple sunucusu içeriğini okuyamaz.
const crypto=require('node:crypto');
const b64=b=>Buffer.from(b).toString('base64url'),coz=s=>Buffer.from(String(s||''),'base64url');
// Yalnızca tarayıcıların bilinen bildirim sunucularına gönderilir.
const SUNUCU=/^(fcm\.googleapis\.com|([\w-]+\.)*push\.apple\.com|([\w-]+\.)*push\.services\.mozilla\.com|([\w-]+\.)*notify\.windows\.com)$/;
const adresUygun=u=>{try{const x=new URL(u);return u.length<1000&&(x.protocol==='https:'&&!x.port&&SUNUCU.test(x.hostname)||!!process.env.BILDIRIM_TEST&&x.origin===process.env.BILDIRIM_TEST)}catch{return false}};
const anahtarUret=()=>{const e=crypto.createECDH('prime256v1');e.generateKeys();return{acik:b64(e.getPublicKey()),gizli:b64(e.getPrivateKey())}};
// RFC 8291 (aes128gcm)
function sifrele(metin,p256dh,auth,tuz=crypto.randomBytes(16),gizli){
 const e=crypto.createECDH('prime256v1');if(gizli)e.setPrivateKey(gizli);else e.generateKeys();const ap=e.getPublicKey(),up=coz(p256dh),h=(s,k,i,n)=>Buffer.from(crypto.hkdfSync('sha256',k,s,i,n));
 const ikm=h(coz(auth),e.computeSecret(up),Buffer.concat([Buffer.from('WebPush: info\0'),up,ap]),32),c=crypto.createCipheriv('aes-128-gcm',h(tuz,ikm,'Content-Encoding: aes128gcm\0',16),h(tuz,ikm,'Content-Encoding: nonce\0',12)),bas=Buffer.alloc(21);
 tuz.copy(bas);bas.writeUInt32BE(4096,16);bas[20]=ap.length;return Buffer.concat([bas,ap,c.update(Buffer.concat([Buffer.from(metin),Buffer.from([2])])),c.final(),c.getAuthTag()])}
function kimlik(uc,V,sahip){const p=coz(V.acik),j=[{typ:'JWT',alg:'ES256'},{aud:new URL(uc).origin,exp:Math.floor(Date.now()/1e3)+43200,sub:sahip}].map(x=>b64(JSON.stringify(x))).join('.');
 const k=crypto.createPrivateKey({key:{kty:'EC',crv:'P-256',x:b64(p.subarray(1,33)),y:b64(p.subarray(33)),d:V.gizli},format:'jwk'});return`vapid t=${j}.${b64(crypto.sign('sha256',Buffer.from(j),{key:k,dsaEncoding:'ieee-p1363'}))}, k=${V.acik}`}
const abonelikUygun=a=>{if(!adresUygun(a?.endpoint))return false;const p=coz(a.keys?.p256dh);if(p.length!==65||p[0]!==4||coz(a.keys?.auth).length!==16)return false;try{const e=crypto.createECDH('prime256v1');e.generateKeys();e.computeSecret(p);return true}catch{return false}};
// Dönen değer: 'tamam', 'yok' (telefon aboneliği silmiş) veya 'sonra' (geçici sorun, yeniden denenmeli)
async function gonder(a,veri,V,sahip){let r;try{r=await fetch(a.uc,{method:'POST',redirect:'error',signal:AbortSignal.timeout(2e4),headers:{TTL:'259200',Urgency:'high','Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',Authorization:kimlik(a.uc,V,sahip)},body:sifrele(JSON.stringify(veri),a.p256dh,a.auth)})}catch(e){return{s:'sonra',ne:e.cause?.code||e.message}}
 const ne=r.ok?'':(await r.text().catch(()=>'')).slice(0,200);if(r.ok)return{s:'tamam'};return{s:r.status===404||r.status===410?'yok':r.status===429||r.status>=500?'sonra':'hata',ne:r.status+' '+ne}}
module.exports={anahtarUret,sifrele,kimlik,abonelikUygun,gonder};
