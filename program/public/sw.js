// Telefon bildirimlerini gösterir. Sayfa dosyalarını saklamaz, siteyi yavaşlatmaz.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',e=>{let v={};try{v=e.data.json()}catch{}e.waitUntil(self.registration.showNotification(v.b||'Sipariş takip',{body:v.g||'',icon:'/ikon-192.png',badge:'/rozet.png',lang:'tr',data:{id:v.id||0}}))});
self.addEventListener('notificationclick',e=>{e.notification.close();const id=e.notification.data?.id||0;
 e.waitUntil((async()=>{const w=(await self.clients.matchAll({type:'window',includeUncontrolled:true}))[0];if(w)try{await w.focus();w.postMessage({siparis:id});return}catch{}await self.clients.openWindow(id?'/?siparis='+id:'/')})())});
