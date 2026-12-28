// Sipariş kağıtlarını (A4) resme çizip PDF yapar, her sipariş bir sayfa. Kağıt ne gösteriyorsa aynısı çıkar.
const EN=1680,BOY=Math.round(EN*297/210);
function ciz(s){
 const c=document.createElement('canvas');c.width=EN;c.height=BOY;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,EN,BOY);g.textBaseline='alphabetic';
 const eski=s.style.zoom;s.style.zoom=1; // ölçüler küçültülmemiş kağıttan alınır
 const R=s.getBoundingClientRect(),k=EN/R.width,X=x=>(x-R.left)*k,Y=y=>(y-R.top)*k,K=k*R.width/s.offsetWidth;
 const yazi=(t,r,st)=>{g.font=`${st.fontStyle} ${st.fontWeight} ${parseFloat(st.fontSize)*K}px ${st.fontFamily}`;g.fillStyle=st.color;const m=g.measureText(t),a=m.fontBoundingBoxAscent,d=m.fontBoundingBoxDescent;g.fillText(t,X(r.left),(Y(r.top)+Y(r.bottom)+a-d)/2,(r.right-r.left)*k*1.04+2)};
 // Safari satır başındaki harf için önceki satırın sonunda boş bir kutu da verir, o sayılmaz
 const kutu=rg=>[...rg.getClientRects()].filter(r=>r.width>0);
 const gez=e=>{if(e.nodeType===3){const st=getComputedStyle(e.parentElement),rg=document.createRange();let L=null;const bas=()=>{if(L)yazi(L.t,L,st);L=null}; // aynı satırdaki sözcükler birlikte yazılır ki boşluklar düzgün olsun
   for(const m of e.data.matchAll(/\S+/g)){rg.setStart(e,m.index);rg.setEnd(e,m.index+m[0].length);const q=kutu(rg);if(q.length===1){const z=q[0];if(L&&Math.abs(L.top-z.top)<2){L.t+=' '+m[0];L.right=z.right}else{bas();L={t:m[0],left:z.left,right:z.right,top:z.top,bottom:z.bottom}}}else{bas();let i=m.index;for(const h of m[0]){rg.setStart(e,i);rg.setEnd(e,i+=h.length);const z=kutu(rg).pop();if(z)yazi(h,z,st)}}}bas();return}
  if(e.nodeType!==1)return;const st=getComputedStyle(e),r=e.getBoundingClientRect();if(!r.width||!r.height||st.display==='none')return;const x=X(r.left),y=Y(r.top),w=r.width*k,h=r.height*k;
  if(e!==s){if(e.tagName==='IMG'){if(e.naturalWidth)g.drawImage(e,x,y,w,h)}else if(!/^rgba\(.*, 0\)$|^transparent$/.test(st.backgroundColor)){g.fillStyle=st.backgroundColor;g.fillRect(x,y,w,h)}
   const B=['Top','Right','Bottom','Left'].map(n=>st[`border${n}Style`]==='none'?0:parseFloat(st[`border${n}Width`])*K);
   if(B[0]&&st.borderTopLeftRadius==='50%'){g.lineWidth=B[0];g.strokeStyle=st.borderTopColor;g.beginPath();g.arc(x+w/2,y+h/2,(Math.min(w,h)-B[0])/2,0,7);g.stroke()}
   else[[x,y+B[0]/2,x+w,y+B[0]/2],[x+w-B[1]/2,y,x+w-B[1]/2,y+h],[x,y+h-B[2]/2,x+w,y+h-B[2]/2],[x+B[3]/2,y,x+B[3]/2,y+h]].forEach((p,i)=>{if(!B[i])return;const n=['Top','Right','Bottom','Left'][i];g.lineWidth=B[i];g.strokeStyle=st[`border${n}Color`];g.setLineDash(st[`border${n}Style`]==='dashed'?[B[i]*3,B[i]*3]:[]);g.beginPath();g.moveTo(p[0],p[1]);g.lineTo(p[2],p[3]);g.stroke();g.setLineDash([])})}
  e.childNodes.forEach(gez)};
 gez(s);s.style.zoom=eski;return c}
export const sayfa=s=>{const c=ciz(s),b=Uint8Array.from(atob(c.toDataURL('image/jpeg',.92).split(',')[1]),x=>x.charCodeAt()),r={b,w:c.width,h:c.height};c.width=c.height=0;return r};
export function pdf(S){
 const P=[],yer=[];let n=0;const yaz=x=>{const d=typeof x==='string'?Uint8Array.from(x,h=>h.charCodeAt()):x;P.push(d);n+=d.length},nesne=(...x)=>{yer.push(n);yaz(`${yer.length} 0 obj\n`);x.forEach(yaz);yaz('\nendobj\n')},akis='q 595.28 0 0 841.89 0 0 cm /R Do Q';
 yaz('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');nesne('<</Type/Catalog/Pages 2 0 R>>');nesne(`<</Type/Pages/Kids[${S.map((_,i)=>`${i*3+3} 0 R`).join(' ')}]/Count ${S.length}>>`);
 S.forEach((p,i)=>{const o=i*3+3;nesne(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595.28 841.89]/Resources<</XObject<</R ${o+1} 0 R>>>>/Contents ${o+2} 0 R>>`);nesne(`<</Type/XObject/Subtype/Image/Width ${p.w}/Height ${p.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${p.b.length}>>stream\n`,p.b,'\nendstream');nesne(`<</Length ${akis.length}>>stream\n${akis}\nendstream`)});
 const x=n,N=yer.length+1;yaz(`xref\n0 ${N}\n0000000000 65535 f \n${yer.map(y=>String(y).padStart(10,'0')+' 00000 n \n').join('')}trailer<</Size ${N}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`);return new Blob(P,{type:'application/pdf'})}
