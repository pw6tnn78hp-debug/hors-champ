'use strict';
const categories = ['Cinéma','Scène','Festivals','Art','Artisanat','Concerts','Nuit','Ateliers','Culture'];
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
      s.soldout!==slots[0].soldout || s.url!==slots[0].url)) return slots;
  const days=new Set(slots.map(s=>s.start));
  const first=slots[0], end=slots[slots.length-1].end;
  if(days.size!==1+(noon(end)-noon(first.start))/86400000) return slots;
  const noTime=slots.every(s=>!s.time || s.time==='00:00');
  if(days.size<(noTime?7:28)) return slots;
  return [{...first,time:'',end,uncertain:true}];
}

function prepare(e) {
  const tags = [...new Set([...e.tags,...e.categories].map(tag).filter(Boolean))];
  const text = norm([e.title,e.venue,e.city,e.description,e.performers,...tags,...e.categories].join(' '));
  const sessions = (e.sessions || [e]).map(s=>({
    start:s.start, end:s.end || s.start, time:s.time || '',
    price: Object.hasOwn(s,'price') ? s.price : e.price,
    soldout:s.soldout ?? e.soldout, url:s.url ?? e.url
  }));
  return {...e,text,tags,sessions:displaySlots(sessions)};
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

function select(index,state,{cat,period,query,free,date,now=''}) {
  const mondayDate=monday(date);
  const from=period==='weekend' ? [date,offset(mondayDate,4)].sort()[1] : date;
  const to=period==='all'?'9999-12-31':period==='today'?date:offset(mondayDate,6);
  const words=norm(query).trim().split(/\s+/).filter(Boolean);
  const hidden=new Set(state.hidden), saved=new Set(state.saved);
  const personal=cat==='Pour toi', bookmarks=cat==='Enregistrés';
  const weights=personal?profile(state,index):null;
  const day=+noon(date), list=[];
  for(const e of index.values()) {
    if (bookmarks ? !saved.has(e.id) : hidden.has(e.id) ||
        (!personal && cat!=='Tous' && !e.categories.includes(cat))) continue;
    if (!words.every(w=>w.startsWith('#') ? e.tags.includes(tag(w)) : e.text.includes(w))) continue;
    const slots=e.sessions.filter(s=> (bookmarks && period==='all' || s.start<=to && s.end>=from)
      && !(personal && s.end===date && s.start===date && s.time && s.time!=='00:00' && s.time<now)
      && (!free || s.price===0));
    if(!slots.length) continue;
    const s=slots.find(v=>!v.soldout && v.end>=date) || slots.find(v=>v.end>=date) || slots[0];
    const row={e,s,slots,date:s.start<from && s.end>=from ? from : s.start};
    if(personal) rank(row,weights,day);
    list.push(row);
  }
  list.sort((a,b)=>(personal && (Number(!!a.s.soldout)-Number(!!b.s.soldout)||b.score-a.score)) ||
    cmp(a.date,b.date)||cmp(a.s.time||'99',b.s.time||'99')||cmp(a.e.title,b.e.title));
  return personal ? diversify(list) : list;
}

if(typeof module!=='undefined') module.exports={prepare,select,monday,offset,profile,safeURL,tag};
if(typeof document!=='undefined') startApp();

function startApp() {
  const $ = sel=>document.querySelector(sel);
  const esc = s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const storage='hc-v2-profile';
  const empty=()=>({saved:[],hidden:[],weights:{},custom:[]});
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
    return {saved:[...new Set(v.saved)],hidden:[...new Set(v.hidden)],weights:v.weights,custom};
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
    try {localStorage.setItem(storage,JSON.stringify(state))}
    catch {notify('Stockage indisponible sur cet appareil.')}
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
  function art(e) {
    const seed=Array.from(e.id).reduce((a,c)=>(a*31+c.charCodeAt(0))>>>0,7);
    const color=['#2546c7','#e85229','#efadbd','#a4bb35','#266c5e','#f3b428','#7075ba','#b63136'][seed%8];
    const black='#1e2021', paper='#f9f6ec', ink=seed%2?black:paper;
    const repeat=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
    const shapes=[
      ()=>repeat(6,i=>'<ellipse cx="'+(12+i*32)+'" cy="60" rx="18" ry="81" transform="rotate(23 '+(12+i*32)+' 60)"/>'),
      ()=>repeat(12,i=>'<path d="M'+(i*22-70)+' 124l80-132h11l-80 132Z"/>'),
      ()=>repeat(15,i=>'<circle cx="'+(35+seed%105)+'" cy="65" r="'+(i*8+4)+'" fill="none" stroke="'+ink+'" stroke-width="4"/>'),
      ()=>'<circle cx="49" cy="46" r="67"/><circle cx="135" cy="94" r="62" fill="'+(ink===paper?black:paper)+'"/>',
      ()=>repeat(7,i=>'<path d="M-5 '+(i*21)+'Q40 '+(i*21-60)+' 93 '+(i*21)+'T190 '+(i*21)+'" fill="none" stroke="'+ink+'" stroke-width="11"/>'),
      ()=>repeat(20,i=>'<ellipse cx="93" cy="58" rx="124" ry="8" transform="rotate('+(i*9)+' 93 58)"/>'),
      ()=>repeat(35,i=>'<rect x="'+(i%7*29-9)+'" y="'+(Math.floor(i/7)*29-11)+'" width="21" height="21" transform="rotate('+(i*5)+' '+(i%7*29)+' '+(Math.floor(i/7)*29)+')"/>'),
      ()=>repeat(9,i=>'<rect x="'+(i*9)+'" y="'+(i*6)+'" width="'+(184-i*18)+'" height="'+(122-i*12)+'" fill="'+(i%2?color:ink)+'"/>'),
      ()=>'<path d="M0 0h90L0 120h90l94-120v120H0Z"/><circle cx="89" cy="57" r="35" fill="'+(ink===black?paper:black)+'"/>'
    ];
    return '<svg class="art" viewBox="0 0 184 121" aria-hidden="true" fill="'+ink+'"><rect width="184" height="121" fill="'+color+'"/><g transform="'+(seed%3?'':'translate(184 0) scale(-1 1)')+'">'+shapes[Math.max(0,categories.indexOf(e.categories[0]))]()+'</g></svg>';
  }
  const active=yes=>' class="'+(yes?'active':'')+'" aria-pressed="'+yes+'"';
  const tabs=['Pour toi','Tous',...categories];
  $('#nav').innerHTML=tabs.map(t=>'<button data-cat="'+t+'">'+t+'</button>').join('');
  function actions(s) {
    const url=safeURL(s.url);
    return (url?'<a target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">Infos et billets</a>':'')+
      (s.uncertain?'':'<button data-act="ics">Agenda</button>')+
      '<button data-act="less">Moins comme ça</button>';
  }
  function card({e,s,slots,reason},i) {
    const saved=state.saved.includes(e.id);
    const multi=slots.length>1;
    const range=s.start!==s.end;
    const desc=e.description && norm(e.description)!==norm(e.title)?e.description:'';
    return '<article data-i="'+i+'"><div class="date"><span class="day">'+(range?'Jusqu’au':weekday.format(noon(s.start)))+'</span>'+
      '<span class="num">'+dd(range?s.end:s.start)+'</span>'+
      (range?'<span class="dateEnd">Du '+dd(s.start)+'</span>':'')+
      '<span class="time">'+esc(s.uncertain?'':range?'Horaires à vérifier':time(s))+'</span></div>'+
      '<div class="info"><div class="summary"><span class="kind">'+esc(e.categories.join(' · '))+'</span>'+
      (reason?'<span class="reason">Pour toi · '+esc(reason)+'</span>':'')+
      '<h2>'+esc(e.title)+'</h2></div><div class="venue">'+esc([e.venue,e.city,!multi?price(s):slots.length+' séances',s.soldout?'Complet':''].filter(Boolean).join(' · '))+'</div>'+
      (s.uncertain?'<div class="reason">Période indicative · Jours et horaires à confirmer auprès du lieu</div>':'')+
      (desc?'<p class="desc">'+esc(desc)+'</p>':'')+
      '<div class="tags">'+e.tags.map(t=>'<button data-tag="'+esc(t)+'">#'+esc(t)+'</button>').join('')+'</div>'+
      '<div class="actions">'+(multi?'<button data-act="dates">Voir les séances</button>':actions(s))+
      (desc.length>0||e.performers?'<button data-act="read" aria-expanded="false">Détails</button>':'')+'</div>'+
      '<div class="extra" hidden>'+(e.performers?'<p>'+esc(e.performers)+'</p>':'')+'</div></div>'+
      ($('#events').classList.contains('plain')?'':art(e))+
      '<button class="save" data-act="save" aria-pressed="'+saved+'" aria-label="'+(saved?'Retirer':'Enregistrer')+' '+esc(e.title)+'">'+bookmark(saved)+'</button></article>';
  }
  function draw(from=0){
    const box=$('#events');
    if(!from) box.replaceChildren();
    box.insertAdjacentHTML('beforeend',rows.slice(from,limit).map((r,i)=>card(r,i+from)).join(''));
    for(const b of box.querySelectorAll('[data-act="read"]:not([aria-expanded="true"])')){
      const article=b.closest('article');
      const p=article.querySelector('.desc');
      b.hidden=!article.querySelector('.extra p') && (!p || p.scrollHeight<=p.clientHeight+1);
    }
    $('#more').hidden=rows.length<=limit;
    if(!rows.length) box.innerHTML='<div class="empty">'+(!ready?'Chargement de la programmation…':failed?'Chargement impossible. Vérifie ta connexion et recharge la page.':cat==='Enregistrés'&&!state.saved.length?'Enregistre une sortie avec le signet pour la retrouver ici.':'Aucune sortie pour ces critères.')+'</div>';
  }
  function render(reset=true) {
    date=today();
    if(reset) limit=24;
    $('#edition').innerHTML='Édition du lundi <br>'+long.format(noon(monday(date)));
    for(const b of document.querySelectorAll('[data-cat],[data-period]')){
      const on=b.dataset.cat===cat || b.dataset.period===period;
      b.classList.toggle('active',on);
      b.setAttribute('aria-pressed',on);
    }
    $('#saved').innerHTML=bookmark(cat==='Enregistrés')+'<span>Enregistrés</span> '+state.saved.length;
    $('#saved').setAttribute('aria-pressed',cat==='Enregistrés');
    const query=$('#q').value, free=$('#free').checked;
    rows=select(index,state,{cat,period,query,free,date,now:clock.format(new Date())});
    $('#status').textContent=cat+' / '+rows.length.toLocaleString('fr-BE')+' sortie'+(rows.length===1?'':'s');
    $('#clear').hidden=!free && !query && period==='all';
    draw();
  }
  function clear(){ $('#q').value='';$('#free').checked=false;period='all';render(); }
  $('#clear').onclick=clear;
  $('#more').onclick=()=>{const from=limit;limit+=24;draw(from)};
  $('#nav').onclick=ev=>{if(ev.target.dataset.cat){cat=ev.target.dataset.cat;render()}};
  $('#saved').onclick=()=>{cat=cat==='Enregistrés'?'Pour toi':'Enregistrés';clear()};
  $('.dates').onclick=ev=>{if(ev.target.dataset.period){period=ev.target.dataset.period;render()}};
  $('#q').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(render,140)};
  $('#free').onchange=()=>render();
  const dialog=$('#modal'), box=$('#modalbody');
  $('#close').onclick=()=>dialog.close();
  function show(html){box.innerHTML=html;dialog.showModal();dialog.scrollTop=0}
  function download(name,data,type){
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  function calendar(e,s) {
    const clean=t=>String(t||'').replace(/\\/g,'\\\\').replace(/\r?\n|\r/g,'\\n').replace(/[,;]/g,'\\$&');
    const ymd=s.start.replace(/-/g,'');
    const timed=/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time)&&s.time!=='00:00';
    const dates=timed?['DTSTART;TZID=Europe/Brussels:'+ymd+'T'+s.time.replace(':','')+'00']:
      ['DTSTART;VALUE=DATE:'+ymd,'DTEND;VALUE=DATE:'+offset(s.end,1).replace(/-/g,'')];
    const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//HORS CHAMP//FR','BEGIN:VEVENT',
      'UID:'+clean(e.id+'-'+ymd+'-'+s.time)+'@hors-champ',
      'DTSTAMP:'+new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d+Z/,'Z'),...dates,
      'SUMMARY:'+clean(e.title),'LOCATION:'+clean(e.venue),
      'DESCRIPTION:'+clean([e.description,time(s),safeURL(s.url)].filter(Boolean).join('\n')),
      'END:VEVENT','END:VCALENDAR',''];
    download('hors-champ.ics',lines.join('\r\n'),'text/calendar;charset=utf-8');
  }
  function hide(e) {
    state.hidden.push(e.id);
    const saved=state.saved.includes(e.id);
    state.saved=state.saved.filter(id=>id!==e.id);
    persist();render(false);
    notify('Sortie masquée.',()=>{
      state.hidden=state.hidden.filter(x=>x!==e.id);
      if(saved&&!state.saved.includes(e.id)) state.saved.push(e.id);
      persist();render(false);
    });
  }
  function showDates({e,s,slots}) {
    show('<h2>'+esc(e.title)+'</h2><p>'+esc(e.venue)+'</p><form><label>Séance<select id="slot">'+
      slots.map((v,j)=>'<option value="'+j+'" '+(s===v?'selected':'')+'>'+esc(label(v))+'</option>').join('')+
      '</select></label></form><div class="actions" id="links"></div>');
    const sel=$('#slot'), links=$('#links');
    sel.onchange=()=>links.innerHTML=actions(slots[sel.value]);
    sel.onchange();
    links.onclick=ev=>{
      if(ev.target.dataset.act==='ics') calendar(e,slots[sel.value]);
      if(ev.target.dataset.act==='less'){dialog.close();hide(e)}
    };
  }
  $('#events').onclick=ev=>{
    const b=ev.target.closest('button');
    if(!b) return;
    const item=b.closest('article'), row=rows[item.dataset.i], {e,s}=row;
    if(b.dataset.tag){
      $('#q').value='#'+b.dataset.tag; cat='Tous'; render();window.scrollTo(0,0);return;
    }
    switch(b.dataset.act) {
      case 'save': {
        const saved=state.saved.includes(e.id);
        state.saved=saved?state.saved.filter(id=>id!==e.id):state.saved.concat(e.id);
        persist();
        if(cat==='Enregistrés') render(false);
        else {
          b.innerHTML=bookmark(!saved);
          b.setAttribute('aria-pressed',!saved);
          b.setAttribute('aria-label',(saved?'Enregistrer ':'Retirer ')+e.title);
          $('#saved').innerHTML=bookmark(false)+'<span>Enregistrés</span> '+state.saved.length;
        }
        break;
      }
      case 'read': {
        const extra=item.querySelector('.extra');
        extra.hidden=!extra.hidden;
        item.querySelector('.info p.desc, .info > p')?.classList.toggle('desc',extra.hidden);
        b.textContent=extra.hidden?'Détails':'Réduire';
        b.setAttribute('aria-expanded',!extra.hidden); break;
      }
      case 'dates':showDates(row);break;
      case 'ics':calendar(e,s);break;
      case 'less':hide(e);break;
    }
  };
  $('#settings').onclick=()=>{
    const choices=[...categories,'Architecture','Design','Théâtre','Jazz','Photo','Documentaire','Ciné-club','Techno','Danse','Littérature','Classique','Céramique'];
    show('<h2>Mes goûts</h2><p>Choisis tes disciplines et tes thèmes. Tes favoris renforcent les suggestions similaires. « Moins comme ça » réduit leur place.</p><div class="choices"></div><button id="reset">Effacer mes choix et réafficher les sorties masquées</button>');
    const buttons=$('.choices');
    function update(){
      buttons.innerHTML=choices.map(c=>'<button data-t="'+tag(c)+'"'+active(state.weights[tag(c)]>0)+'>'+c+'</button>').join('');
    }
    update();
    buttons.onclick=ev=>{
      const t=ev.target.dataset.t;
      if(!t)return;
      if(state.weights[t])delete state.weights[t];else state.weights[t]=6;
      persist();update();render();
    };
    $('#reset').onclick=()=>{state.weights={};state.hidden=[];persist();render();dialog.close()};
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
      if(confirm('Remplacer les favoris, sorties personnelles et goûts de cet appareil ?')){
        state=data;persist();rebuild();clear();
      }
    }catch{notify('Fichier de sauvegarde invalide.')}
    ev.target.value='';
  };
  document.addEventListener('visibilitychange',()=>{if(!document.hidden && (date!==today() || cat==='Pour toi')) render(false)});
  document.addEventListener('hc-images',ev=>{
    $('#events').classList.toggle('plain',!ev.detail);draw();
  });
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
