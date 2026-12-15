'use strict';
const categories = ['Cinéma','Scène','Festivals','Art','Concerts','Nuit','Ateliers','Culture'];
const norm = text => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/œ/g,'oe');
const tag = text => norm(text).replace(/[^a-z0-9]/g,'');
const iso = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Brussels'});
const clock=new Intl.DateTimeFormat('fr-BE',{timeZone:'Europe/Brussels',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const today = () => iso.format(new Date());
const noon = date => new Date(date+'T12:00:00Z');
const offset = (date, n) => new Date(+noon(date)+n*86400000).toISOString().slice(0,10);
const monday = date => offset(date,-((noon(date).getUTCDay()+6)%7));
const cmp = (a,b) => a<b ? -1 : a>b ? 1 : 0;
const safeURL = value => {
  try {
    const url = new URL(value);
    if (/^https?:$/.test(url.protocol) && !url.username) return url.href;
  } catch {}
  return '';
};

// Some weekly opening calendars are exported as every day, including
// midnight placeholders. Keep source records intact, but never offer an
// unverified appointment when a long run has no gaps or distinct booking data.
function displaySlots(slots) {
  if(slots.length<7 || slots.some(s=>s.end!==s.start || s.price!==slots[0].price ||
      s.soldout!==slots[0].soldout || s.url!==slots[0].url || s.tickets!==slots[0].tickets || s.page!==slots[0].page)) return slots;
  const days=new Set(slots.map(s=>s.start));
  const first=slots[0], end=slots[slots.length-1].end;
  if(days.size!==1+(noon(end)-noon(first.start))/86400000) return slots;
  const noTime=slots.every(s=>!s.time || s.time==='00:00');
  if(days.size<(noTime?7:28)) return slots;
  return [{...first,time:'',end,uncertain:true}];
}

function prepare(e) {
  const groups=[...new Set(e.categories.map(c=>c==='Artisanat'?'Ateliers':c))];
  const tags = [...new Set([...e.tags,...e.categories,...groups].map(tag).filter(Boolean))];
  const text = norm([e.title,e.venue,e.city,e.description,e.performers,...tags,...e.categories].join(' '));
  const sessions = (e.sessions || [e]).map(s=>({
    start:s.start, end:s.end || s.start, time:s.time || '',
    price: Object.hasOwn(s,'price') ? s.price : e.price,
    soldout:s.soldout ?? e.soldout, url:s.url ?? e.url,
    page:s.page ?? e.page, agenda:s.agenda ?? e.agenda, finish:s.finish ?? e.finish,
    tickets:s.tickets ?? e.tickets, homepage:s.homepage ?? e.homepage
  }));
  return {...e,categories:groups,cityKey:norm(e.city),text,tags,sessions:displaySlots(sessions)};
}

function profile(state, index) {
  const weights = new Map(Object.entries(state.weights));
  function vote(id,n) {
    const e=index.get(id);
    if (!e) return;
    for (const t of e.tags) weights.set(t, (weights.get(t)||0)+n);
    const place='@'+norm(e.venue);
    if(e.venue) weights.set(place,(weights.get(place)||0)+n/2);
  }
  (state.liked||[]).forEach(id=>vote(id,4));
  state.saved.forEach(id=>vote(id,2));
  state.hidden.forEach(id=>vote(id,-3));
  return weights;
}

function rank(row, weights, day) {
  const {e,s}=row;
  let best=0, signal=0;
  for(const t of [...e.tags,'@'+norm(e.venue)]) {
    const w=Math.min(9,Math.max(-9,weights.get(t)||0));
    signal+=w;
    if(w>best) { best=w; row.reason=t.startsWith('@')?e.venue:'#'+t; }
  }
  const time=s.time && s.time!=='00:00';
  const date = Math.max(0,(+noon(s.start)-day)/86400000);
  const quality = (time?1:0) + (e.description?0.7:0) + (s.url?0.3:0);
  const editorial = e.categories.some(c=>c!=='Culture'&&c!=='Ateliers')?1.3:0;
  row.score=editorial-(s.uncertain?1:0)+signal/Math.sqrt(e.tags.length||1)+quality+4/(1+date/5);
}

// Limit repetition in the opening selection. The remaining list stays ranked.
function diversify(list) {
  const top=[], used=new Set(), places=new Set(), genres=new Map();
  for (const row of list) {
    const c=row.e.categories[0];
    if (places.has(row.e.venue) || (genres.get(c)||0)>=2 || row.s.soldout || row.score<0) continue;
    places.add(row.e.venue);
    genres.set(c,(genres.get(c)||0)+1);
    used.add(row);
    top.push(row);
    if (top.length===8) break;
  }
  return top.concat(list.filter(r=>!used.has(r)));
}

// Lightweight French query parsing, with no external service. Keep unrecognised
// terms for the existing full-text and exact hashtag search.
const months='janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre'.split(' ');
const zones={
  'Bruxelles':'Schaerbeek,Etterbeek,Saint-Josse-Ten-Noode,Ixelles,Saint-Gilles,Molenbeek-Saint-Jean,Anderlecht',
  'Schaerbeek':'Saint-Josse-Ten-Noode,Evere,Bruxelles,Woluwe-Saint-Lambert,Etterbeek',
  'Evere':'Schaerbeek,Haren,Woluwe-Saint-Lambert,Bruxelles',
  'Saint-Josse-Ten-Noode':'Bruxelles,Schaerbeek',
  'Etterbeek':'Bruxelles,Schaerbeek,Ixelles,Auderghem,Woluwe-Saint-Pierre,Woluwe-Saint-Lambert',
  'Woluwe-Saint-Lambert':'Woluwe-Saint-Pierre,Evere,Schaerbeek,Etterbeek',
  'Woluwe-Saint-Pierre':'Etterbeek,Auderghem,Woluwe-Saint-Lambert',
  'Auderghem':'Woluwe-Saint-Pierre,Etterbeek,Ixelles,Watermael-Boitsfort',
  'Watermael-Boitsfort':'Auderghem,Ixelles,Uccle',
  'Ixelles':'Saint-Gilles,Bruxelles,Etterbeek,Auderghem,Watermael-Boitsfort,Uccle,Forest',
  'Uccle':'Forest,Ixelles,Bruxelles,Watermael-Boitsfort',
  'Forest':'Uccle,Saint-Gilles,Ixelles,Anderlecht',
  'Saint-Gilles':'Forest,Ixelles,Bruxelles,Anderlecht',
  'Anderlecht':'Forest,Saint-Gilles,Bruxelles,Molenbeek-Saint-Jean',
  'Molenbeek-Saint-Jean':'Anderlecht,Bruxelles,Koekelberg,Berchem-Sainte-Agathe,Jette',
  'Koekelberg':'Molenbeek-Saint-Jean,Ganshoren,Jette,Berchem-Sainte-Agathe',
  'Jette':'Ganshoren,Laeken,Koekelberg,Molenbeek-Saint-Jean',
  'Ganshoren':'Jette,Koekelberg,Berchem-Sainte-Agathe',
  'Berchem-Sainte-Agathe':'Ganshoren,Koekelberg,Molenbeek-Saint-Jean',
  'Laeken':'Jette,Bruxelles,Neder-Over-Heembeek',
  'Haren':'Evere,Neder-Over-Heembeek',
  'Neder-Over-Heembeek':'Haren,Laeken'
};
const aliases={'saint josse':'Saint-Josse-Ten-Noode',molenbeek:'Molenbeek-Saint-Jean',schaerbek:'Schaerbeek',schaarbeek:'Schaerbeek',boitsfort:'Watermael-Boitsfort',berchem:'Berchem-Sainte-Agathe'};
const areaNames=Object.fromEntries(Object.keys(zones).map(n=>[norm(n).replaceAll('-',' '),n]));
const names={...areaNames,...aliases};
const areaPattern=new RegExp('\\b(autour (?:de |d )?|pres (?:de |d )?|proche (?:de |d )?|aux alentours (?:de |d )?|a |dans |sur )?('+Object.keys(names).sort((a,b)=>b.length-a.length).join('|')+')\\b');
const monthPattern=new RegExp('\\b(?:(\\d{1,2})(?:er)?(?: (?:et|au) (\\d{1,2}))? )?('+months.join('|')+')(?: (20\\d\\d))?\\b');
const shortDate=d=>d.slice(8)+'/'+d.slice(5,7);
function parseSearch(input,day){
  let q=norm(input).replace(/[’'–-]/g,' ').replace(/(\d),(\d)/g,'$1.$2').replace(/[,;!?]/g,' ').replace(/\s+/g,' ').trim();
  const result={labels:[],words:[],cats:[],from:'',to:'',max:null,strict:false,onlyFree:false};
  const mark=x=>result.labels.push(x);
  const take=(pattern,fn)=>{const m=q.match(pattern);if(m){fn(m);q=q.replace(m[0],' ').replace(/\s+/g,' ').trim()}};
  take(/(?:\b(moins de|moins d|sous|jusqu a|maximum|max|budget de|budget|pas plus de|au plus)\s*|(<=|<)\s*)?(\d+(?:\.\d{1,2})?)\s*(?:€|euros?\b|eur\b)(?:\s*(?:maximum|max)\b)?/,m=>{
    result.max=Number(m[3]);result.strict=['moins de','moins d','sous'].includes(m[1])||m[2]==='<';
    mark((result.strict?'< ':'≤ ')+String(result.max).replace('.',',')+' €');
  });
  take(/\b(?:gratuit(?:e)?s?|entree libre|sans frais)\b/,()=>{result.onlyFree=true;mark('Gratuit')});
  take(areaPattern,m=>{
    result.city=names[m[2]];
    const nearby=/^(?:autour|pres|proche|aux)/.test(m[1]||'');
    result.cities=new Set([result.city,...(nearby?zones[result.city].split(','):[])].map(norm));
    mark(nearby?result.city+' et alentours':result.city);
  });
  const weekend=/\bweek ?end\b/.test(q);
  const next=/\b(?:week ?end prochain|prochain week ?end)\b/.test(q);
  const setDates=(a,b)=>{result.from=a;result.to=b;mark(a===b?shortDate(a):shortDate(a)+' au '+shortDate(b))};
  const week=d=>{const mon=monday(d);setDates(offset(mon,4),offset(mon,6))};
  q=q.replace(/\b(?:ce |le |prochain )?week ?end(?: prochain)?\b/,' ').replace(/\s+/g,' ').trim();
  take(monthPattern,m=>{
    const month=months.indexOf(m[3])+1;
    let year=Number(m[4]||day.slice(0,4));
    const build=(y,n)=>y+'-'+String(month).padStart(2,'0')+'-'+String(n).padStart(2,'0');
    const endDay=y=>Number(m[2]||m[1]||new Date(Date.UTC(y,month,0)).getUTCDate());
    const first=build(year,Number(m[1]||1));
    if(!m[4] && build(year,endDay(year))<day && !(weekend && m[1] && Number.isFinite(+noon(first)) && offset(monday(first),6)>=day))year++;
    const a=build(year,Number(m[1]||1)),b=build(year,endDay(year));
    if(!Number.isFinite(+noon(a))||!Number.isFinite(+noon(b))||offset(a,0)!==a||offset(b,0)!==b||b<a){
      result.invalid=true;mark('Date invalide');return;
    }
    if(weekend&&m[1]&&!m[2])week(a);
    else {setDates(a,b);result.weekendsOnly=weekend&&!m[1];if(result.weekendsOnly)mark('Week-ends')}
  });
  if(!result.from && !result.invalid){
    if(weekend)week(offset(day,next?7:0));
    else if(/\bdemain\b/.test(q))take(/\bdemain\b/,()=>setDates(offset(day,1),offset(day,1)));
    else if(/\baujourd hui\b/.test(q))take(/\baujourd hui\b/,()=>setDates(day,day));
    else take(/\bcette semaine\b/,()=>setDates(day,offset(monday(day),6)));
  }
  take(/(?<!#)\b(?:en |le |ce )?soir\b/,m=>{
    result.evening=true;
    mark('Dès 18 h');
    if(m[0]==='ce soir'&&!result.from)setDates(day,day);
  });
  const weekdays=['lundi','mardi','mercredi','jeudi','vendredi','samedi','dimanche'];
  take(/(?<!#)\b(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)(?: prochain)?\b/,m=>{
    if(result.from||result.invalid)return;
    const target=offset(monday(day),weekdays.indexOf(m[1]));
    const d=target<day?offset(target,7):target;
    setDates(d,d);
  });
  for(const [re,c] of [
    [/(?<!#)\b(?:expos?|expositions?)(?: d art)?\b/,'Art'],
    [/(?<!#)\b(?:concerts?)\b/,'Concerts'],
    [/(?<!#)\b(?:films?|cinema|cine)\b/,'Cinéma'],
    [/(?<!#)\b(?:ateliers?|cours|formations?|stages?)\b/,'Ateliers'],
    [/(?<!#)\b(?:festivals?)\b/,'Festivals'],
    [/(?<!#)\b(?:soirees?|clubbing)\b/,'Nuit'],
    [/(?<!#)\b(?:spectacles?)\b/,'Scène']
  ])take(re,()=>{result.cats.push(c);mark(c)});
  if(result.labels.length){
    q=q.replace(/\b(?:je|j|aimerais|voudrais|souhaite|veux|peux|tu|me|moi|on|nous|cherche|recherche|trouve|trouver|voir|sortir|faire|quoi|que|quel|quelle|quels|quelles|y|a|t|il|ou|pour|avec|vers|en|sur|dans|le|la|l|les|une?|des|du|au|aux|de|d|ce|cette|ces|est|et|sorties?|evenements?)\b/g,' ');
  } else q=norm(input);
  result.words=q.trim().split(/\s+/).filter(Boolean);
  return result;
}

function matchesBudget(s,filters,allowUnknown){
  if(filters.onlyFree && s.price!==0)return false;
  if(filters.max===null)return true;
  if(s.price==null)return !!allowUnknown;
  return filters.strict?s.price<filters.max:s.price<=filters.max;
}

function paragraphs(value){
  const blocks=String(value||'').replace(/\s+(?=(?:Infos pratiques|Tarifs?|Prix|Programme|Réservations?|Horaires?|Accès|Inscriptions?)\s*[:])/g,'\n').split(/\n+/);
  const output=[];
  for(const block of blocks){
    let part='';
    const sentences=block.trim().split(/(?<=[.!?…])\s+(?=[A-ZÀ-Þ0-9«])/u);
    for(const sentence of sentences){
      if(part && (part.length>195 || part.length+sentence.length>350)){
        output.push(part); part='';
      }
      part+=(part?' ':'')+sentence;
    }
    if(part)output.push(part);
  }
  return output;
}

function select(index,state,{cat,period,query,free,date,now='',parsed,allowUnknown=false}) {
  const mondayDate=monday(date);
  const filters=parsed||parseSearch(query,date);
  if(filters.invalid)return [];
  const from=filters.from? (filters.from<date?date:filters.from):period==='weekend' ? [date,offset(mondayDate,4)].sort()[1] : date;
  const to=filters.to|| (period==='all'?'9999-12-31':period==='today'?date:offset(mondayDate,6));
  const words=filters.words;
  const hidden=new Set(state.hidden), saved=new Set(state.saved);
  const personal=cat==='Pour toi', bookmarks=cat==='Enregistrés';
  const weights=personal?profile(state,index):null;
  const day=+noon(date), list=[];
  for(const e of index.values()) {
    if (bookmarks ? !saved.has(e.id) : hidden.has(e.id) ||
        (!personal && cat!=='Tous' && !e.categories.includes(cat))) continue;
    if (filters.cities && !filters.cities.has(e.cityKey))continue;
    if (!filters.cats.every(c=>e.categories.includes(c)))continue;
    if (!words.every(w=>w.startsWith('#') ? e.tags.includes(tag(w)) : e.text.includes(w))) continue;
    const slots=e.sessions.filter(s=> (bookmarks && period==='all' && !filters.from || from<=to && s.start<=to && s.end>=from)
      && (!filters.weekendsOnly || [5,6,0].includes(noon(s.start).getUTCDay()))
      && (!filters.evening || (s.start===s.end && s.time>='18:00' && s.time<'24:00'))
      && matchesBudget(s,filters,allowUnknown)
      && !(personal && s.end===date && s.start===date && s.time && s.time!=='00:00' && s.time<now)
      && (!free || s.price===0));
    if(!slots.length) continue;
    const s=slots.find(v=>!v.soldout && v.end>=date) || slots.find(v=>v.end>=date) || slots[0];
    const row={e,s,slots,date:s.start<from && s.end>=from ? from : s.start};
    if(personal) rank(row,weights,day);
    row.proximity=filters.city && e.cityKey!==norm(filters.city)?1:0;
    row.unpriced=filters.max!==null && s.price==null?1:0;
    list.push(row);
  }
  list.sort((a,b)=>a.unpriced-b.unpriced || a.proximity-b.proximity || (personal && (Number(!!a.s.soldout)-Number(!!b.s.soldout)||b.score-a.score)) ||
    cmp(a.date,b.date)||cmp(a.s.time||'99',b.s.time||'99')||cmp(a.e.title,b.e.title));
  return personal && !filters.labels.length ? diversify(list) : list;
}

const planKey = (id,s)=>JSON.stringify([id,s.start,s.time||'']);
const stamp = t=>new Date(t).toISOString().replace(/[-:]|\.\d{3}/g,'');
const validHour=t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t);
function brusselsTime(day,hour) {
  // For a repeated hour in autumn, use its first occurrence. Skip missing spring hours.
  const wall=Date.parse(day+'T'+hour+':00Z');
  for(const delta of [2,1]){
    const value=wall-delta*3600000;
    if(iso.format(value)===day && clock.format(value)===hour) return stamp(value);
  }
  return '';
}
function external(s) {
  const links=[], seen=new Set();
  const booking=/^https?:\/\/(?:tickets?\.|(?:www\.)?feverup\.com\/)|\/(?:book-tickets|subscribe|billetterie)(?:[.?/]|$)/i.test(s.page||'');
  const primary=booking && s.agenda?s.agenda:s.page;
  for (const [label,url] of [['Page de l’événement',primary],['Billetterie',s.tickets],['Inscription',booking?s.page:''],
        ['Fiche visit.brussels',s.agenda],['Site de l’organisateur',s.homepage],['Site officiel',s.url]]) {
    const href=safeURL(url);
    if (!href || seen.has(href) || (label==='Site officiel' && links.length)) continue;
    seen.add(href);
    links.push({label,href});
  }
  return links;
}
function ics(e,s) {
  if(s.uncertain || s.start!==s.end) throw Error('Choisis une date précise.');
  const clean=t=>String(t||'').replace(/\\/g,'\\\\').replace(/\r?\n|\r/g,'\\n').replace(/[,;]/g,'\\$&');
  const ymd=s.start.replace(/-/g,'');
  const dates=[];
  if(validHour(s.time) && s.time!=='00:00'){
    const start=brusselsTime(s.start,s.time);
    if(!start) throw Error('Horaire à vérifier.');
    dates.push('DTSTART:'+start);
    if(validHour(s.finish) && s.finish!==s.time) {
      const finish=brusselsTime(s.finish<s.time?offset(s.start,1):s.start,s.finish);
      if(finish && finish>start) dates.push('DTEND:'+finish);
    }
  } else dates.push('DTSTART;VALUE=DATE:'+ymd,'DTEND;VALUE=DATE:'+offset(s.start,1).replace(/-/g,''));
  const link=external(s)[0]?.href;
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//HORS CHAMP//Bruxelles FR//FR','CALSCALE:GREGORIAN',
    'BEGIN:VEVENT','UID:'+clean(e.id+'-'+ymd+'-'+s.time)+'@hors-champ','DTSTAMP:'+stamp(Date.now()),...dates,
    'SUMMARY:'+clean(e.title),'LOCATION:'+clean([e.venue,e.address,e.city].filter(Boolean).join(', ')),
    'DESCRIPTION:'+clean([e.description,link].filter(Boolean).join('\n')),
    ...(link?['URL:'+link]:[]),'END:VEVENT','END:VCALENDAR',''];
  const encoder=new TextEncoder();
  return lines.map(line=>{
    let n=0,out='';
    for(const c of line){
      const size=encoder.encode(c).length;
      if(n+size>75){out+='\r\n ';n=1}
      out+=c;n+=size;
    }
    return out;
  }).join('\r\n');
}

if(typeof module!=='undefined') module.exports={prepare,select,monday,offset,profile,safeURL,tag,ics,stamp,external,planKey,parseSearch,paragraphs,swipeDismiss};
if(typeof document!=='undefined') startApp();

function swipeDismiss({x,y,handle},endX,endY){
  const dy=endY-y;
  if(Math.abs(dy)<72 || Math.abs(dy)<Math.abs(endX-x)*1.6)return false;
  return !!handle;
}

function startApp() {
  const $ = sel=>document.querySelector(sel);
  const esc = s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const storage='hc-v2-profile';
  const empty=()=>({saved:[],hidden:[],weights:{},custom:[],liked:[],plans:[]});
  const validDay=s=>typeof s==='string' && /^\d{4}-\d\d-\d\d$/.test(s) && isFinite(+noon(s)) && offset(s,0)===s;
  function validate(v) {
    const strings=a=>Array.isArray(a)&&a.every(x=>typeof x==='string');
    if(!strings(v.saved)||!strings(v.hidden)||!v.weights||typeof v.weights!=='object'||
       !Object.values(v.weights).every(Number.isFinite)||!Array.isArray(v.custom)) throw Error();
    const custom=v.custom.map(x=>{
      if(!x || typeof x.id!=='string'||x.id.startsWith('hc-')||typeof x.title!=='string'||
         !validDay(x.start)||!strings(x.tags)||!strings(x.categories)) throw Error();
      const {id,title,venue,start,time,price,tags,categories,url,description}=x;
      return {id,title,venue:String(venue||''),start,time:String(time||''),
        price:Number.isFinite(price)&&price>=0?price:null,tags,categories,url:safeURL(url),description:String(description||'')};
    });
    const plans=Array.isArray(v.plans)?v.plans.filter(p=>p && typeof p.id==='string' && validDay(p.start) &&
      typeof p.time==='string' && typeof p.title==='string' && typeof p.venue==='string')
      .map(({id,start,time,title,venue})=>({id,start,time,title,venue})):[];
    return {plans,liked:strings(v.liked)?[...new Set(v.liked)]:[],saved:[...new Set(v.saved)],hidden:[...new Set(v.hidden)],weights:v.weights,custom};
  }
  let state=empty(),cat='Pour toi',period='all',limit=24,rows=[],ready=false,failed=false;
  let index=new Map(), imported=[], toastTimer, searchTimer, date=today();
  try {state=validate(JSON.parse(localStorage.getItem(storage)))} catch {}
  function notify(message, undo) {
    clearTimeout(toastTimer);
    const n=$('#notice');
    n.textContent=message;
    if(undo) {
      const button=document.createElement('button');
      button.textContent='Annuler';
      button.onclick=()=>{undo();n.hidden=true};
      n.append(button);
    }
    n.hidden=false;
    toastTimer=setTimeout(()=>n.hidden=true,5500);
  }
  function persist(){
    try {localStorage.setItem(storage,JSON.stringify(state));return true}
    catch {notify('Stockage indisponible sur cet appareil.');return false}
  }
  function rebuild(){
    index=new Map(imported.map(e=>[e.id,e]));
    for(const e of state.custom) index.set(e.id,prepare(e));
  }
  const bookmark=on=>'<svg width="20" height="22" viewBox="0 0 20 24" fill="'+(on?'currentColor':'none')+'" stroke="currentColor" stroke-width="1.6"><path d="M3 2h14v19l-7-5-7 5z"/></svg>';
  const fmt=(options)=>new Intl.DateTimeFormat('fr-BE',{...options,timeZone:'Europe/Brussels'});
  const weekday=fmt({weekday:'short'}), long=fmt({day:'numeric',month:'long',year:'numeric'});
  const dd=d=>d.slice(8)+'/'+d.slice(5,7);
  const price=s=>s.price===0?'Gratuit':s.price==null?'Tarif à vérifier':Number(s.price).toLocaleString('fr-BE')+' €';
  const time=s=>s.time==='00:00'?'Horaire à vérifier':s.time;
  const label=s=>[dd(s.start)+(s.end>s.start?' au '+dd(s.end):''),time(s),s.soldout?'Complet':'',price(s)].filter(Boolean).join(' · ');
  const heart=on=>'<svg width="21" height="21" viewBox="0 0 24 24" fill="'+(on?'currentColor':'none')+'" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 21S2 14 2 7.8C2 2 9 1 12 6c3-5 10-4 10 1.8C22 14 12 21 12 21Z"/></svg>';
  const active=yes=>' class="'+(yes?'active':'')+'" aria-pressed="'+yes+'"';
  const tabs=['Pour toi','Tous',...categories];
  $('#nav').innerHTML=tabs.map(t=>'<button data-cat="'+t+'">'+t+'</button>').join('');
  function savedCount(){
    $('#saved').innerHTML=bookmark(cat==='Enregistrés')+'<span>Enregistrés</span> '+state.saved.length;
  }
  function updateCounter(){
    const n=state.plans.filter(p=>p.start>=today()).length;
    $('#counter').textContent=n||'';
  }
  function picture(e,detail=false) {
    const url=safeURL(e.image);
    if(!url.startsWith('https://')||document.body.classList.contains('no-images')) return '';
    const src=new URL(url);
    if(src.hostname==='agendabrussels2.imgix.net' && !src.search){
      src.searchParams.set('w',detail?'1050':'460');
      src.searchParams.set('auto','format,compress');
      src.searchParams.set('fit','max');
    }
    return '<figure><img alt="" decoding="async" referrerpolicy="no-referrer" loading="'+(detail?'eager':'lazy')+'" src="'+esc(src.href)+'">'+
      (detail && e.credit?'<figcaption>'+esc(e.credit)+'</figcaption>':'')+'</figure>';
  }
  function card({e,s,slots,reason},i) {
    const saved=state.saved.includes(e.id), liked=state.liked.includes(e.id);
    const range=s.start!==s.end;
    const desc=e.description && norm(e.description)!==norm(e.title)?e.description:'';
    const img=document.body.classList.contains('compact')?'':picture(e);
    const meta=[e.venue,e.city,s.soldout?'Complet':'',slots.length>1?slots.length+' séances':price(s)].filter(Boolean);
    return '<article data-i="'+i+'" class="'+(img?'illustrated':'')+'">'+
      '<div class="date"><span class="day">'+(range?'Jusqu’au':weekday.format(noon(s.start)))+'</span>'+
      '<span class="num">'+dd(range?s.end:s.start)+'</span><span class="time">'+esc(range?'':time(s))+'</span></div>'+
      img+'<div class="info"><div class="summary"><span class="kind">'+esc(e.categories.join(' · '))+'</span>'+
      (reason?'<span class="reason">Pour toi · '+esc(reason)+'</span>':'')+
      '<h2><button class="openEvent" data-act="detail">'+esc(e.title)+'</button></h2></div>'+
      '<div class="venue">'+esc(meta.join(' · '))+'</div>'+
      (desc?'<p class="desc">'+esc(desc)+'</p>':'')+
      '<div class="tags">'+e.tags.map(t=>'<button data-tag="'+esc(t)+'">#'+esc(t)+'</button>').join('')+'</div>'+
      '<div class="actions"><button data-act="detail">'+(slots.length>1?'Voir les séances':'Voir la fiche')+'</button>'+
      (range?'':'<button data-act="plan">'+(planned(e,s)?'Dans mon agenda':'Ajouter à l’agenda')+'</button>')+'</div></div>'+
      '<div class="marks">'+
      '<button data-act="like" aria-pressed="'+liked+'" aria-label="J’aime ce type de sortie">'+heart(liked)+'</button>'+
      '<button data-act="save" aria-pressed="'+saved+'" aria-label="'+(saved?'Retirer ':'Enregistrer ')+esc(e.title)+'">'+bookmark(saved)+'</button></div></article>';
  }
  function draw(from=0){
    const box=$('#events');
    if(!from) box.replaceChildren();
    box.insertAdjacentHTML('beforeend',rows.slice(from,limit).map((r,i)=>card(r,i+from)).join(''));
    $('#more').hidden=rows.length<=limit;
    if(!rows.length) box.innerHTML='<div class="empty">'+(!ready?'Chargement de la programmation…':failed?'Chargement impossible. Vérifie ta connexion et recharge la page.':cat==='Enregistrés'&&!state.saved.length?'Enregistre une sortie avec le signet pour la retrouver ici.':'Aucune sortie pour ces critères.')+'</div>';
  }
  let allowUnknown=false;
  function render(reset=true) {
    date=today();
    updateCounter();
    if(reset) limit=24;
    $('#edition').innerHTML='Édition du lundi <br>'+long.format(noon(monday(date)));
    for(const b of document.querySelectorAll('[data-cat],[data-period]')){
      const on=b.dataset.cat===cat || b.dataset.period===period;
      b.classList.toggle('active',on);
      b.setAttribute('aria-pressed',on);
    }
    savedCount();
    $('#saved').setAttribute('aria-pressed',cat==='Enregistrés');
    const query=$('#q').value, free=$('#free').checked;
    const parsed=parseSearch(query,date);
    if(manualPeriod && parsed.from){
      parsed.from=parsed.to='';
      parsed.weekendsOnly=false;
      parsed.labels=parsed.labels.filter(x=>!/^\d{2}\//.test(x)&&x!=='Week-ends');
      parsed.labels.push('Période manuelle');
    }
    const opts={cat,period,query,free,date,parsed,now:clock.format(new Date())};
    const budget=parsed.max!==null && !free && !parsed.onlyFree;
    rows=select(index,state,{...opts,allowUnknown:budget&&allowUnknown});
    const note=$('#criteria');
    note.replaceChildren();
    if(parsed.labels.length){
      const summary=document.createElement('span');
      summary.textContent=parsed.labels.concat(parsed.words).join(' · ');
      note.append(summary);
      if(parsed.cities?.size>1){
        const towns=document.createElement('details');
        towns.innerHTML='<summary>Zones incluses</summary>'+esc([...parsed.cities].map(c=>Object.keys(zones).find(x=>norm(x)===c)).join(', '));
        note.append(towns);
      }
    }
    if(budget){
      const total=allowUnknown?rows.length:select(index,state,{...opts,allowUnknown:true}).length;
      const known=allowUnknown?select(index,state,opts).length:rows.length;
      const count=total-known;
      if(count){
        const b=document.createElement('button');
        b.textContent=(allowUnknown?'Masquer':'Inclure')+' les tarifs inconnus ('+count+')';
        b.onclick=()=>{allowUnknown=!allowUnknown;render()};
        note.append(b);
      }
    }
    for(const b of document.querySelectorAll('[data-period]')){
      if(parsed.from){b.classList.remove('active');b.setAttribute('aria-pressed','false')}
    }
    $('#status').textContent=cat+' / '+rows.length.toLocaleString('fr-BE')+' sortie'+(rows.length===1?'':'s');
    $('#clear').hidden=!free && !query && period==='all';
    draw();
  }
  let manualPeriod=false;
  function clear(){manualPeriod=false;allowUnknown=false;$('#suggestion').hidden=true; $('#q').value='';$('#free').checked=false;period='all';render(); }
  $('#clear').onclick=clear;
  $('#more').onclick=()=>{const from=limit;limit+=24;draw(from)};
  $('#nav').onclick=ev=>{if(ev.target.dataset.cat){cat=ev.target.dataset.cat;render()}};
  $('#saved').onclick=()=>{cat=cat==='Enregistrés'?'Pour toi':'Enregistrés';clear()};
  $('.dates').onclick=ev=>{if(ev.target.dataset.period){
    manualPeriod=true;
    period=ev.target.dataset.period;render()}};
  const suggest=$('#suggestion');
  $('#q').onfocus=()=>suggest.hidden=!!$('#q').value;
  document.addEventListener('focusin',ev=>{if(!ev.target.closest('#suggestion,.search'))suggest.hidden=true});
  document.addEventListener('pointerdown',ev=>{if(!ev.target.closest('#suggestion,.search'))suggest.hidden=true});
  $('#example').onclick=()=>{manualPeriod=false;$('#q').value=$('#example').textContent;suggest.hidden=true;cat='Tous';period='all';allowUnknown=false;$('#free').checked=false;render()};
  $('#q').oninput=()=>{manualPeriod=false;suggest.hidden=true;allowUnknown=false;clearTimeout(searchTimer);searchTimer=setTimeout(render,140)};
  $('#free').onchange=()=>render();
  const dialog=$('#modal'), box=$('#modalbody');
  $('#close').onclick=()=>dialog.close();
  let swipe;
  dialog.addEventListener('touchstart',ev=>{
    swipe=null;
    if(!['event','settings','taste'].includes(dialog.dataset.kind)||ev.touches.length!==1||
       ev.target.closest('button,a,input,select,.slotList'))return;
    const t=ev.touches[0];
    swipe={x:t.clientX,y:t.clientY,handle:!!ev.target.closest('.head')};
  },{passive:true});
  dialog.addEventListener('touchcancel',()=>swipe=null,{passive:true});
  dialog.addEventListener('touchend',ev=>{
    const t=ev.changedTouches[0];
    if(swipe && t && swipeDismiss(swipe,t.clientX,t.clientY))dialog.close();
    swipe=null;
  },{passive:true});

  function show(html,kind=''){
    box.onclick=null;box.onchange=null;
    dialog.dataset.kind=kind; box.innerHTML=html;
    if(!dialog.open) dialog.showModal();
    dialog.scrollTop=0;
  }
  dialog.addEventListener('close',()=>{box.onclick=null;box.onchange=null;box.replaceChildren();dialog.dataset.kind=''});
  dialog.addEventListener('click',ev=>{
    if(ev.target===dialog){
      const r=dialog.getBoundingClientRect();
      if(ev.clientX<r.left||ev.clientX>r.right||ev.clientY<r.top||ev.clientY>r.bottom) dialog.close();
    }
  });
  function download(name,data,type){
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  function planned(e,s) {
    return state.plans.some(p=>planKey(p.id,p)===planKey(e.id,s));
  }
  function toggle(field,e){
    const set=new Set(state[field]);
    if(set.has(e.id))set.delete(e.id);else set.add(e.id);
    state[field]=Array.from(set);
    persist();savedCount();
    return set.has(e.id);
  }
  function hide(e){
    const before={saved:state.saved.includes(e.id),liked:state.liked.includes(e.id)};
    for(const k of ['saved','liked']) state[k]=state[k].filter(id=>id!==e.id);
    state.hidden.push(e.id);persist();dialog.close();render(false);
    notify('Sortie masquée.',()=>{
      state.hidden=state.hidden.filter(x=>x!==e.id);
      for(const field of ['saved','liked'])if(before[field])state[field].push(e.id);
      persist();render(false);
    });
  }
  function refreshCard(row){
    const i=rows.indexOf(row), el=$('article[data-i="'+i+'"]');
    if(el) el.outerHTML=card(row,i);
    if(cat==='Enregistrés'&&!state.saved.includes(row.e.id))render(false);
  }
  function choice(t,label){
    return '<button data-t="'+esc(t)+'"'+active(state.weights[t]>0)+'>'+esc(label)+'</button>';
  }
  function tune(button){
    const t=button.dataset.t;
    if(state.weights[t]>0)delete state.weights[t];else state.weights[t]=6;
    button.classList.toggle('active',state.weights[t]>0);
    button.setAttribute('aria-pressed',state.weights[t]>0);
    persist();
  }
  function exportFile(e,s){
    const area=$('#exportStatus');
    let body;
    try{body=ics(e,s)}catch(err){area.textContent=err.message;return}
    const type='text/calendar;charset=utf-8';
    download('hors-champ.ics',body,type);
    area.textContent='Ouvre hors-champ.ics dans les téléchargements de Safari, puis confirme l’ajout dans ton calendrier.';
  }
  function fileShare(e,s){
    try{
      const file=new File([ics(e,s)],'hors-champ.ics',{type:'text/calendar'});
      if(navigator.share && navigator.canShare?.({files:[file]})) return file;
    } catch {}
    return null;
  }
  function openAgenda(){
    const list=state.plans.slice().sort((a,b)=>cmp(a.start,b.start)||cmp(a.time,b.time));
    const groups=new Map();
    for(const p of list) {
      if(!groups.has(p.start))groups.set(p.start,[]);
      groups.get(p.start).push(p);
    }
    const groupHTML=([day,items])=>'<section class="planDay"><h3>'+esc(weekday.format(noon(day))+' '+long.format(noon(day)))+'</h3>'+
      items.map(p=>{
        const i=list.indexOf(p);
        return '<div class="planRow"><button data-open="'+i+'"><b>'+esc(p.time&&p.time!=='00:00'?p.time:'À confirmer')+'</b>'+
          '<span>'+esc(p.title)+'<small>'+esc(p.venue)+'</small></span></button>'+
          '<button data-remove="'+i+'" aria-label="Retirer '+esc(p.title)+' de mon agenda">✕</button></div>';
      }).join('')+'</section>';
    const dates=Array.from(groups);
    const upcoming=dates.filter(([d])=>d>=today()), past=dates.filter(([d])=>d<today());
    show('<h2>Mon agenda</h2><p>Mes séances sur cet appareil</p>'+
      (upcoming.map(groupHTML).join('')||'<p class="hint">Aucune séance à venir. Choisis une sortie puis « Ajouter à mon agenda ».</p>')+
      (past.length?'<details><summary>Sorties passées</summary>'+past.reverse().map(groupHTML).join('')+'</details>':'')+
      '<button class="primary" data-browse>Découvrir les sorties</button><p class="hint" id="planInfo" role="status"></p>','agenda');
    box.onclick=ev=>{
      const b=ev.target.closest('button');if(!b)return;
      if(b.hasAttribute('data-browse')){dialog.close();cat='Pour toi';clear();return}
      if(b.dataset.remove!=null){
        state.plans=state.plans.filter(p=>p!==list[b.dataset.remove]);
        persist();render(false);openAgenda();return;
      }
      const p=list[b.dataset.open];if(!p)return;
      const e=index.get(p.id);
      const s=e?.sessions.find(x=>planKey(p.id,x)===planKey(p.id,p));
      if(!s){$('#planInfo').textContent='Cette séance ne figure plus au catalogue. Vérifie auprès du lieu.';return}
      detail({e,s,slots:[s]},true);
    };
  }
  $('#planner').onclick=openAgenda;
  function detail(row,back=false,focusDates=false){
    const {e,slots}=row;
    let s=row.s;
    const liked=state.liked.includes(e.id), saved=state.saved.includes(e.id);
    const desc=e.full||e.description;
    show((back?'<button class="subtle" data-op="back">Mon agenda</button>':'')+
      '<div class="kind">'+esc(e.categories.join(' · '))+'</div><h2>'+esc(e.title)+'</h2>'+
      '<p class="where">'+esc([e.venue,e.address,e.city].filter(Boolean).join(' · '))+'</p>'+
      '<div class="quick"><button data-op="like" aria-pressed="'+liked+'">'+heart(liked)+' J’aime ce type de sortie</button>'+
      '<button data-op="save" aria-pressed="'+saved+'">'+bookmark(saved)+' '+(saved?'Enregistré':'Enregistrer')+'</button></div>'+
      '<div id="slotArea"></div><div id="ticket"></div>'+
      picture(e,true)+(desc?'<div class="description">'+paragraphs(desc).map(p=>'<p>'+esc(p)+'</p>').join('')+'</div>':'')+
      (e.performers && e.performers!==e.title?'<p>'+esc(e.performers)+'</p>':'')+
      '<h3>Plus de sorties similaires</h3><p class="hint">Sélectionne les thèmes à privilégier dans « Pour toi ».</p>'+
      '<div class="choices">'+e.tags.map(t=>choice(t,'#'+t)).join('')+'</div>'+
      '<button data-op="less" class="subtle">Moins comme ça</button>','event');
    const slotsBox=$('#slotArea'), ticket=$('#ticket');
    let file;
    function update(message=''){
      const multi=slots.length>1;
      const dateText=long.format(noon(s.start))+(s.end!==s.start?' au '+long.format(noon(s.end)):'');
      const when=[dateText,s.uncertain?'Période indicative':time(s)||'Horaire à vérifier',s.finish&&!s.uncertain?'fin '+s.finish:'',price(s),s.soldout?'Complet':''].filter(Boolean).join(' · ');
      const inAgenda=planned(e,s);
      const precise=!s.uncertain && s.start===s.end;
      const urls=external(s);
      file=precise&&inAgenda?fileShare(e,s):null;
      ticket.innerHTML='<div class="when">'+esc(when)+'</div>'+
        (multi?'<button class="subtle" data-op="choose">Choisir une séance ('+slots.length+')</button>':'')+
        '<div class="web">'+urls.map(({label,href})=>'<div class="destination"><a href="'+esc(href)+'" rel="noreferrer" target="_self">'+label+'<small>'+esc(new URL(href).hostname.replace(/^www[.]/,''))+'</small></a><button data-op="copy" aria-label="Copier le lien · '+label+'">Copier</button></div>').join('')+'</div>'+
        (precise?(inAgenda?
          '<button class="primary" data-op="agenda">✓ Dans mon agenda</button>'+
          '<div class="exports"><button data-op="ics">Calendrier Apple (.ics)</button>'+
          (file?'<button data-op="share">Partager le fichier</button>':'')+
          '<button data-op="remove">Retirer</button></div>':
          '<button class="primary" data-op="plan">Ajouter à mon agenda</button>') :
          '<p class="hint">Les jours et horaires restent à confirmer auprès du lieu. Utilise le signet pour retrouver cette sortie.</p>')+
        '<div role="status" id="exportStatus">'+esc(message)+'</div>';
    }
    function choose(){
      slotsBox.innerHTML='<h3>Choisir une séance</h3><div class="slotList">'+slots.map((v,i)=>
        '<button data-slot="'+i+'"'+active(v===s)+'>'+esc(weekday.format(noon(v.start))+' '+label(v))+'</button>').join('')+'</div>';
      slotsBox.scrollIntoView({block:'nearest'});
    }
    update();
    if(focusDates&&slots.length>1)choose();
    box.onclick=async ev=>{
      const b=ev.target.closest('button');if(!b)return;
      if(b.dataset.slot!=null){
        s=slots[Number(b.dataset.slot)];slotsBox.replaceChildren();update();return;
      }
      if(b.dataset.t){tune(b);render(false);return}
      switch(b.dataset.op){
        case 'copy':{
          const href=b.previousElementSibling.href;
          try {
            await navigator.clipboard.writeText(href);b.textContent='Copié';
          }catch{
            const field=document.createElement('input');field.readOnly=true;
            field.setAttribute('aria-label','Lien à copier');field.value=href;
            b.closest('.destination').after(field);field.focus();field.select();
          }
          break;
        }
        case 'like': {
          const yes=toggle('liked',e);
          b.innerHTML=heart(yes)+(yes?' Plus de sorties similaires':' J’aime ce type de sortie');
          b.setAttribute('aria-pressed',yes);render(false);break;
        }
        case 'save': {
          const yes=toggle('saved',e);
          b.innerHTML=bookmark(yes)+(yes?' Enregistré':' Enregistrer');
          b.setAttribute('aria-pressed',yes);render(false);break;
        }
        case 'choose':if(slotsBox.childElementCount)slotsBox.replaceChildren();else choose();break;
        case 'back':case 'agenda':openAgenda();break;
        case 'plan': {
          if(!planned(e,s))state.plans.push({id:e.id,title:e.title,venue:e.venue||'',start:s.start,time:s.time});
          const stored=persist();updateCounter();refreshCard(row);
          update(stored?'Séance ajoutée dans HORS CHAMP. Pour Calendrier Apple, ouvre le fichier .ics.':'Ajout temporaire uniquement. Stockage indisponible.');
          break;
        }
        case 'remove':
          state.plans=state.plans.filter(p=>planKey(p.id,p)!==planKey(e.id,s));
          persist();updateCounter();render(false);if(back)openAgenda();else update('Séance retirée.');break;
        case 'ics':exportFile(e,s);break;
        case 'share':
          try{await navigator.share({files:[file]})}
          catch(err){if(err.name!=='AbortError' && $('#exportStatus'))$('#exportStatus').textContent='Partage indisponible. Utilise le lien .ics.'}
          break;
        case 'less':hide(e);break;
      }
    };
  }
  $('#events').onclick=ev=>{
    const item=ev.target.closest('article');if(!item)return;
    const row=rows[item.dataset.i], {e}=row;
    const b=ev.target.closest('button');
    if(b?.dataset.tag){
      $('#q').value='#'+b.dataset.tag; cat='Tous'; render();window.scrollTo(0,0);return;
    }
    if(!b && window.getSelection()?.toString())return;
    switch(b?.dataset.act){
      case 'like':{
        const yes=toggle('liked',e);
        refreshCard(row);notify(yes?'Tu verras plus de sorties similaires dans « Pour toi ».':'Préférence retirée.');break;
      }
      case 'save':toggle('saved',e);refreshCard(row);break;
      case 'plan':
        if(planned(e,row.s)){openAgenda();break}
        detail(row,false,true);
        if(row.slots.length===1) box.querySelector('[data-op="plan"]')?.click();
        break;
      default:detail(row);break;
    }
  };
  $('#settings').onclick=()=>{
    const choices=[...categories,'Artisanat','Architecture','Design','Théâtre','Jazz','Photo','Documentaire','Ciné-club','Techno','Danse','Littérature','Classique','Céramique'];
    const extra=Object.keys(state.weights).filter(t=>!choices.some(c=>tag(c)===t));
    show('<h2>Mes goûts</h2><p>Qu’aimerais-tu voir plus souvent ?</p><div class="choices">'+
      choices.concat(extra).map(c=>choice(tag(c),c)).join('')+'</div>'+
      '<p class="hint">Le cœur renforce les thèmes et le lieu d’une sortie. Le signet la garde dans tes favoris.</p>'+
      '<button class="primary" id="discover">Voir mes recommandations</button>'+
      '<button id="reset">Réinitialiser mes goûts et les sorties masquées</button>','taste');
    box.onclick=ev=>{
      const b=ev.target.closest('button');if(!b)return;
      if(b.dataset.t){tune(b);render(false)}
      if(b.id==='discover'){cat='Pour toi';clear();dialog.close();window.scrollTo(0,0)}
      if(b.id==='reset'){state.weights={};state.hidden=[];state.liked=[];persist();render();dialog.close()}
    };
  };
  $('#add').onclick=()=>{
    show('<h2>Nouvelle sortie</h2><form id="new"><label>Titre<input name="title" required></label><label>Lieu<input name="venue" required></label><label>Date<input type="date" name="start" min="'+today()+'" required></label><label>Heure<input type="time" name="time"></label><label>Discipline<select name="category">'+categories.map(c=>'<option>'+c+'</option>').join('')+'</select></label><label>Prix en euros, vide si inconnu<input name="price" type="number" min="0" step="0.01"></label><label>Tags séparés par des virgules<input name="tags"></label><label>Lien officiel<input type="url" name="url"></label><label>Description<textarea name="description"></textarea></label><button>Ajouter et enregistrer</button></form>');
    $('#new').onsubmit=ev=>{
      ev.preventDefault();
      const f=Object.fromEntries(new FormData(ev.target));
      const id=crypto.randomUUID();
      state.custom.push({...f,id,categories:[f.category],url:safeURL(f.url),tags:f.tags.split(',').map(tag).filter(Boolean),price:f.price===''?null:Number(f.price)});
      state.saved.push(id);persist();rebuild();dialog.close();cat='Enregistrés';clear();
    };
  };
  $('#backup').onclick=()=>download('hors-champ-profil.json',JSON.stringify(state,null,2),'application/json');
  $('#restore').onchange=async ev=>{
    const f=ev.target.files[0]; if(!f)return;
    try{
      const data=validate(JSON.parse(await f.text()));
      if(confirm('Remplacer les favoris, agenda, sorties personnelles et goûts de cet appareil ?')){
        state=data;persist();rebuild();clear();
      }
    }catch{notify('Fichier de sauvegarde invalide.')}
    ev.target.value='';
  };
  document.addEventListener('visibilitychange',()=>{if(!document.hidden && date!==today()) render(false)});
  document.addEventListener('hc-layout',()=>draw());
  document.addEventListener('error',ev=>{
    const img=ev.target;
    if(img instanceof HTMLImageElement){
      img.closest('article')?.classList.remove('illustrated');
      img.closest('figure')?.remove();
    }
  },true);
  rebuild();render();
  fetch('events.json').then(r=>{if(!r.ok)throw Error();return r.json()}).then(data=>{
    imported=data.events.map(prepare);
    if(data.updated_at){
      const stamp=long.format(new Date(data.updated_at));
      $('#source').innerHTML='Programmation issue de <a href="https://www.visit.brussels/fr/visiteurs/agenda" target="_blank" rel="noopener noreferrer">agenda.brussels / visit.brussels</a> · Collecte du '+stamp+(validDay(data.through)?' · Jusqu’au '+long.format(noon(data.through)):'');
    }
    rebuild();
  }).catch(()=>{failed=true}).finally(()=>{ready=true;render()});
  if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
}
