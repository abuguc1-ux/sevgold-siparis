// WhatsApp mesajını sipariş alanlarına ayırır. acik: ekranda bulunan alanlar. Alanı olmayan bilgi mesajdaki haliyle nota yazılır.
const FIX={bilklik:'bileklik',bileklk:'bileklik',bilezk:'bilezik',dikjat:'dikkat',dikat:'dikkat',kildi:'kilidi',tasli:'taşlı',taslı:'taşlı',tas:'taş',gramina:'gramına',grami:'gramı',sekilde:'şekilde',agirlastiracak:'ağırlaştıracak',agir:'ağır',degil:'değil',onemli:'önemli',musteri:'müşteri',siparis:'sipariş',kalinlik:'kalınlık',yuzuk:'yüzük',kupe:'küpe',kunye:'künye',sari:'sarı',takim:'takım',ayni:'aynı',aynisi:'aynısı',icin:'için',kirmizi:'kırmızı'};
const P=['kolye','bileklik','bilezik','yüzük','küpe','künye','zincir','halhal'],SAY={bir:1,iki:2,'üç':3,'dört':4,'beş':5,'altı':6,yedi:7,sekiz:8,dokuz:9,on:10};
const lo=s=>s.toLocaleLowerCase('tr'),up=s=>s?s[0].toLocaleUpperCase('tr')+s.slice(1):s,BIT='(?![a-zçğıöşü])';
const TEMIZ=raw=>raw.split(/\r?\n/).map(s=>s.replace(/^\[[^\]]*\]\s*[^:]{1,40}:\s*/,'').replace(/^\d{1,2}[.\/]\d{1,2}[.\/]\d{2,4},? \d{1,2}:\d{2} - [^:]{1,40}:\s*/,'').trim()).filter(s=>s&&!/^\d{1,2}:\d{2}$/.test(s));
// Yazım hatalarını düzeltir, düzeltilenleri f listesine ekler
const duzelt=(s,f)=>s.replace(/[a-zçğıöşüİ]+/gi,w=>{const y=FIX[lo(w)]||FIX[w.toLowerCase()];if(!y)return w;const z=w[0]!==w[0].toLowerCase()?up(y):y;if(z===w)return w;f.push(w+' → '+z);return z});
export const imla=raw=>{const f=[];return{m:duzelt(raw,f),f}};
// Kağıda basılacak hali: gönderen adı ve saat bilgisi olmadan
export const sade=raw=>TEMIZ(raw||'').join('\n');
export function ayir(raw,acik={}){const V=k=>!!acik[k]?.g;
 const f=[],o={},boy=[],not=[],dik=[],mod=[],kil=[];let adet='',parca='';
 let ls=TEMIZ(raw).map(s=>duzelt(s,f));
 const son=ls[ls.length-1];
 if(ls.length>1&&!/\d|[!?]/.test(son)&&son.split(/\s+/).length<4&&!/kilit|kilid|taş|logo|takım|adet|gram|beyaz|sarı|rose|parlak|kumlu|mat|acil|dikkat|bombeli|viyana|gurmet|olacak|olsun/.test(lo(son))&&!P.some(p=>lo(son).includes(p)))o.musteri=up(ls.pop());
 for(const s of ls){let t=lo(s),r=t,m,hit=0;const al=(re,fn)=>{if(m=r.match(re)){fn(m);r=r.replace(m[0],' ');hit=1}};
  if(/(^|\s)acil/.test(t)){o.acil=true;r=r.replace(/acil/,'');hit=1}
  if(V('ayar'))al(new RegExp('(\\d{1,2})\\s*(k|kt|ayar)'+BIT),m=>o.ayar=m[1]+'K');
  const once=o.gram;if(V('gram'))al(new RegExp('(\\d+(?:[.,]\\d+)?)\\s*(gram|gr|g)'+BIT),m=>o.gram=once?once+' / '+m[1]:m[1]);
  if(V('mm'))al(new RegExp('(\\d+(?:[.,]\\d+)?)\\s*(mm|milim|milimetre)'+BIT),m=>o.mm=m[1]);
  if(V('adet'))al(new RegExp('(?:^|\\s)(\\d+|'+Object.keys(SAY).join('|')+')\\s*(adet|tane)'+BIT),m=>adet=String(SAY[m[1]]||m[1]));
  const p=P.filter(x=>t.includes(x));
  if(V('boy'))al(new RegExp('(\\d+(?:[.,]\\d+)?)\\s*(cm|santim)'+BIT),m=>{boy.push({ad:p[0]?up(p[0]):'',boy:m[1]});if(p[0])r=r.replace(p[0],'')});
  if(!hit&&p.length===1&&t===p[0]&&(V('boy')||V('model'))){parca=up(p[0]);continue}
  r=r.replace(/olacak|şekilde|olsun|[-–.,:()]/g,' ').replace(/\s+/g,' ').trim();
  if(hit&&!r)continue;
  if(/dikkat|önemli|!|‼/.test(t))dik.push(s);
  else if(V('model')&&hit&&/^[a-zçğıöşü ]*(gurmet|bombeli|viyana)[a-zçğıöşü ]*$/.test(r)&&r.split(' ').length<7)mod.push(up(r));
  else if(V('kilit')&&(/kilit|kilid|logo$/.test(t)||(/taşlı|logo/.test(t)&&!/viyana|gurmet|bombeli|takım/.test(t))))kil.push(s);
  else if(V('model')&&!hit&&/viyana|bombeli|gurmet|takım|model /.test(t)&&t.split(' ').length<8)mod.push(s);
  else if(V('renk')&&/^(full )?(beyaz|sarı|rose|kırmızı|parlak|kumlu|mat)( |$)/.test(t))o.renk=[o.renk,s].filter(Boolean).join(', ');
  else not.push(s)}
 if(parca&&!boy.length)(V('model')?mod:not).push(parca);
 o.boy=boy.map(i=>[i.ad||(boy.length<2?parca:''),i.boy+' cm'].filter(Boolean).join(' ')).join(', ');o.adet=adet;
 o.model=mod.join(', ');o.kilit=kil.join(', ');o.dikkat=dik.join('\n');o.not=not.join('\n');
 return{o,f}}
