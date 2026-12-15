const {test}=require('node:test');
const assert=require('node:assert/strict');
const {prepare,select,monday,offset,profile,safeURL}=require('../app.js');
const date='2026-12-15';
const e={id:'a',title:'Été',performers:'Chloé',city:'Ixelles',venue:'A',categories:['Cinéma'],tags:['Festival Cinéma'],
  sessions:[{start:date,time:'09:00',soldout:true},{start:'2026-12-18',price:0,time:'17:00'}]};
const b={...e,id:'b',venue:'B',tags:['Jazz'],categories:['Concerts'],sessions:[{start:date,time:'21:00'}]};
const index=new Map([e,b].map(x=>[x.id,prepare(x)]));
const state={weights:{},saved:[],hidden:[]};
const list=(filters={},prefs={})=>select(index,{...state,...prefs},{date,period:'all',cat:'Tous',query:'',...filters});
test('Brussels week',()=>{
  assert.equal(monday('2027-01-03'),'2026-12-28');
  assert.equal(offset('2027-03-28',1),'2027-03-29');
});
test('exact tags and accent folding',()=>{
  assert.equal(list({query:'ete chloe #festivalcinema Ixelles'}).length,1);
  assert.equal(list({query:'#fest'}).length,0);
});
test('conjunctive date and price filter at session level',()=>{
  assert.equal(list({period:'today',free:true}).length,0);
  assert.equal(list({period:'weekend',free:true})[0].s.time,'17:00');
  assert.equal(list({period:'today',cat:'Pour toi',now:'11:00'}).length,1);
  assert.equal(list({period:'today',cat:'Cinéma'})[0].s.soldout,true);
});
test('preferences, bookmarks and hidden events',()=>{
  assert.equal(list({cat:'Pour toi'},{weights:{cinema:6}})[0].e.id,'a');
  assert.equal(list({cat:'Pour toi'},{weights:{jazz:6}})[0].reason,'#jazz');
  assert.equal(list({cat:'Enregistrés'},{saved:['a']}).length,1);
  assert.equal(list({},{hidden:['a']})[0].e.id,'b');
  assert.ok(profile({...state,saved:['b']},index).get('jazz')>0);
  assert.ok(profile({...state,hidden:['b']},index).get('jazz')<0);
});
test('external links',()=>{
  assert.equal(safeURL('javascript:alert(1)'),'');
  assert.equal(safeURL('https://example.org'),'https://example.org/');
});
test('ranges include Friday and Sunday',()=>{
  const item=prepare({...b,sessions:[{start:'2026-12-14',end:'2026-12-18'}]});
  assert.equal(select(new Map([['b',item]]),state,{date,period:'weekend',query:'',cat:'Tous'}).length,1);
});
test('long consecutive ranges display as unconfirmed, preserving distinct tickets and gaps',()=>{
  const sessions=Array.from({length:35},(_,i)=>({start:offset(date,i),time:'14:00'}));
  const range=prepare({...e,sessions}).sessions;
  assert.equal(range.length,1);
  assert.equal(range[0].uncertain,true);
  assert.equal(range[0].end,sessions.at(-1).start);
  assert.equal(prepare({...e,sessions:sessions.slice(0,10)}).sessions.length,10);
  assert.equal(prepare({...e,sessions:sessions.filter((_,i)=>i!==3)}).sessions.length,34);
  assert.equal(prepare({...e,sessions:sessions.map(s=>({...s,time:'00:00'}))}).sessions[0].time,'');
  sessions[7].url='https://example.org/ticket';
  assert.equal(prepare({...e,sessions}).sessions.length,35);
});
const {ics,external,planKey}=require('../app.js');
test('calendar uses Brussels winter and summer offsets, including overnight ends',()=>{
  const jan=ics(e,{start:'2027-01-15',end:'2027-01-15',time:'19:30',finish:'21:00'});
  assert.match(jan,/DTSTART:20270115T183000Z/);
  assert.match(jan,/DTEND:20270115T200000Z/);
  const may=ics(e,{start:'2027-05-01',end:'2027-05-01',time:'23:00',finish:'03:30'});
  assert.match(may,/DTSTART:20270501T210000Z/);
  assert.match(may,/DTEND:20270502T013000Z/);
  assert.throws(()=>ics(e,{start:'2027-03-28',end:'2027-03-28',time:'02:30'}));
});
test('calendar protects line boundaries, rejects uncertain intervals and separates appointments',()=>{
  const s={start:date,end:date,time:''};
  const text=ics({...e,title:'É'.repeat(90)+'\nINJECT:1'},s);
  assert.match(text,/DTSTART;VALUE=DATE:20261215/);
  assert.ok(text.split('\r\n').every(l=>Buffer.byteLength(l)<=75));
  assert.doesNotMatch(text,/\r\nINJECT/);
  assert.throws(()=>ics(e,{...s,uncertain:true}));
  assert.notEqual(planKey(e.id,s),planKey(e.id,{...s,time:'12:00'}));
});
test('event and ticket links remain session-specific',()=>{
  const a=prepare({...e,page:'https://example.org/a',tickets:'https://example.org/ticket',
    sessions:[{start:date},{start:date,tickets:'',page:'https://example.org/b'}]});
  assert.equal(external(a.sessions[0]).length,2);
  assert.equal(external(a.sessions[1]).length,1);
  assert.equal(external(a.sessions[1])[0].href,'https://example.org/b');
});
test('hearts influence affinity independently of bookmarks',()=>{
  const liked={...state,liked:['b']};
  assert.ok(profile(liked,index).get('jazz')>profile({...state,saved:['b']},index).get('jazz'));
  assert.equal(list({cat:'Enregistrés'},liked).length,0);
});

const {parseSearch,paragraphs,swipeDismiss}=require('../app.js');
test('Week-end, commune et plafond strict',()=>{
  const query='Je cherche une expo d’art pour le weekend du 16 janvier, à moins de 15 euros, autour de Schaerbeek';
  const parsed=parseSearch(query,date);
  assert.deepEqual([parsed.from,parsed.to,parsed.words],['2027-01-15','2027-01-17',[]]);
  const count=(price,allowUnknown=false,start='2027-01-16',city='Schaerbeek')=>{
    const row=prepare({...e,city,categories:['Art'],sessions:[{start,price}]});
    return select(new Map([[e.id,row]]),state,{cat:'Tous',date,period:'all',query,allowUnknown}).length;
  };
  assert.equal(count(14.99),1);
  assert.equal(count(15),0);
  assert.equal(count(null),0);
  assert.equal(count(null,true),1);
  assert.equal(count(0,false,'2027-01-18'),0);
  assert.equal(count(0,false,'2027-01-16','Uccle'),0);
});
test('Dates et texte libre',()=>{
  assert.equal(parseSearch('expo le 31 février',date).invalid,true);
  assert.equal(parseSearch('concert samedi',date).from,'2026-12-19');
  assert.deepEqual(parseSearch('Miles Davis',date).words,['miles','davis']);
});
test('Artisanat reste un thème',()=>{
  const row=prepare({...e,categories:['Artisanat','Ateliers']});
  assert.deepEqual(row.categories,['Ateliers']);
  assert.ok(row.tags.includes('artisanat'));
});
test('Lecture et fermeture tactile',()=>{
  assert.deepEqual(paragraphs('Concert. Prix : 12 €'),['Concert.','Prix : 12 €']);
  const start={x:50,y:200,handle:false,top:true,bottom:false};
  assert.equal(swipeDismiss({...start,handle:true},50,300),true);
  assert.equal(swipeDismiss(start,50,100),false);
  assert.equal(swipeDismiss({...start,bottom:true},50,100),false);
  assert.equal(swipeDismiss({...start,handle:true},50,110),true);
  assert.equal(swipeDismiss({...start,handle:true},50,180),false);
});
test('Film vendredi soir filtre les horaires sans chercher le mot soir',()=>{
  const sessions=['17:59','18:00','21:20',''].map(time=>({start:'2026-12-18',time}));
  const row=prepare({...e,sessions});
  const results=select(new Map([[e.id,row]]),state,{cat:'Tous',date,period:'all',query:'film vendredi soir'});
  assert.deepEqual(results[0].slots.map(s=>s.time),['18:00','21:20']);
  assert.equal(parseSearch('cinéma ce soir',date).from,date);
});
test('Horaires et expressions en français',()=>{
  assert.equal(list({query:'un concert de jazz après 19h'}).length,1);
  assert.equal(list({query:'concert avant 21h'}).length,0);
  assert.equal(list({query:'concert vers 20h30'}).length,1);
  assert.equal(list({query:'film ce matin'}).length,1);
  assert.equal(list({query:'concert à 25h'}).length,0);
  assert.equal(parseSearch('après-demain',date).from,'2026-12-17');
});
test('Genres, nature de la sortie et lieu',()=>{
  const a=prepare({...b,title:'One-man-show de Louise',categories:['Scène'],tags:['humour']});
  assert.ok(a.themes.includes('solo'));
  const parsed=parseSearch('one man show',date);
  const opts={cat:'Scène',date,period:'all',parsed};
  parsed.venue=a.venue;
  assert.equal(select(new Map([[a.id,a]]),state,opts).length,1);
  parsed.venue='Autre salle';
  assert.equal(select(new Map([[a.id,a]]),state,opts).length,0);
});
test('Une seule page informative, billets distincts',()=>{
  const page='https://test.be/sortie',agenda='https://www.visit.brussels/fr/agenda/test';
  assert.deepEqual(external({page,agenda,tickets:page}).map(l=>l.href),[page]);
  assert.deepEqual(external({page:'javascript:alert(1)',agenda}).map(l=>l.href),[agenda]);
});
test('Sélection hebdomadaire variée et sans séance complète',()=>{
  const {weekly}=require('../app.js');
  const data=new Map(Array.from({length:9},(_,i)=>[i,prepare({...b,id:i,title:'Test '+i,venue:'Salle '+i,tags:i<3?['jazz']:[],sessions:[{start:date,time:'20:00',soldout:i===0}]})]));
  const picks=weekly(data,{...state,weights:{jazz:4}},date,'19:00',()=>.5);
  assert.deepEqual(picks.map(p=>p.label),['Temps fort','Temps fort','Pour toi','Pour toi','Hors de tes habitudes']);
  assert.equal(new Set(picks.map(p=>p.e.id)).size,5);
  assert.ok(picks.every(p=>!p.s.soldout));
  assert.equal(weekly(data,state,date,'21:00').length,0);
});
const {remainingTonight,lastChance,relative,point,issue,interpretLocal,decodePoll}=require('../app.js');
test('Dernière chance écarte les dates provisoires et la limite du catalogue',()=>{
  const ex=prepare({...e,categories:['Art'],sessions:[{start:date,time:'00:00'}]});
  assert.equal(lastChance(ex,date),'');
  ex.sessions[0].end=offset(date,6);
  assert.equal(lastChance(ex,date),offset(date,6));
  assert.equal(lastChance(ex,date,offset(date,6)),'');
  ex.sessions[0].end=offset(date,7);
  assert.equal(lastChance(ex,date),'');
});
test('Ce soir garde les séances futures non complètes',()=>{
  const slots=['17:00','19:30','21:00','22:00'].map(time=>({start:date,end:date,time,soldout:time==='21:00'}));
  assert.equal(remainingTonight([{slots}],date,'20:00')[0].s.time,'22:00');
  assert.equal(remainingTonight([{slots}],date,'23:00').length,0);
});
test('Distance indicative et lieux inconnus',()=>{
  assert.equal(point({venue:'Inconnu'}),null);
  const a=point({venue:'Flagey'});
  assert.equal(relative(a,a).km,0);
  assert.ok(relative(a,[a[0]+.01,a[1]]).km>1);
});
test('Édition déterministe et favoris par lieu',()=>{
  assert.deepEqual(issue(index,state,date,'08:00'),issue(index,state,date,'08:00'));
  assert.ok(profile({...state,follow:['@a']},index).get('@a')>0);
});
test('Réponses limitées aux identifiants de la proposition',()=>{
  const id='12345678-1234-1234-1234-123456789012',ids=['hc-'+'a'.repeat(24),'hc-'+'b'.repeat(24)];
  const hash=v=>'#choix='+encodeURIComponent(JSON.stringify([id,ids,id,v]));
  assert.deepEqual(decodePoll(hash(ids)).votes,ids);
  assert.equal(decodePoll(hash([ids[0],ids[0]])),null);
  assert.equal(decodePoll(hash(['bad'])),null);
  assert.equal(decodePoll('#choix=%zz'),null);
});
test('Réponse locale limitée à des filtres autorisés',()=>{
  assert.equal(interpretLocal('["concert","jazz","samedi"]'),'concert jazz samedi');
  assert.equal(interpretLocal('["<b>texte</b>"]'),'');
  assert.equal(interpretLocal('invalide'),'');
});

test('profile survives a dropped listing and a later return',()=>{
  const {remember}=require('../app.js');
  const state={saved:['a'],liked:['b','a']};
  const index=new Map(['a','b'].map(id=>[id,{title:id,venue:'Bruxelles',start:date}]));
  state.memories=remember(state,index);
  assert.equal(state.memories.length,2);
  assert.deepEqual(remember(JSON.parse(JSON.stringify(state)),new Map()),state.memories);
  index.get('a').title='Actualisé';
  assert.equal(remember(state,index)[0].title,'Actualisé');
  state.liked=[];
  assert.equal(remember(state,index).length,1);
});
test('recover likes and saves without losing the malformed original',()=>{
  const {readProfile}=require('../app.js');
  const raw=JSON.stringify({saved:['a'],liked:['b'],custom:42});
  const m=new Map([['profile',raw]]);
  const v=readProfile({getItem:k=>m.get(k)??null,setItem:(k,x)=>m.set(k,x)},'profile',x=>{
    if(!Array.isArray(x.custom))throw Error();
    return x;
  });
  assert.deepEqual(v.saved,['a']);assert.deepEqual(v.liked,['b']);
  assert.equal(m.get('profile-recovery'),raw);
});
test('organizer event outranks Visit, but generic home and ticket links do not',()=>{
  const agenda='https://www.visit.brussels/fr/agenda/test',url='https://example.be/fr/event/123';
  assert.equal(external({agenda,page:agenda,url})[0].href,url);
  assert.equal(external({agenda,page:'https://example.be/fr/'})[0].href,agenda);
  assert.equal(external({agenda,page:agenda,url,tickets:url})[0].href,agenda);
  assert.equal(external({agenda,page:'https://example.be/billetterie/show'})[0].label,'Réserver');
});
test('barre de navigation : remontée cumulative et petits mouvements',()=>{
  const {toolbarState}=require('../app.js');
  let bar={y:0,travel:0,away:false};
  for(const [y,hidden] of [[15,false],[100,true],[560,true],[520,true],[470,true],[438,false],[441,false],[490,true],[0,false]]){
    bar=toolbarState(bar,y);
    assert.equal(bar.away,hidden);
  }
});
test('geste court et rapide uniquement depuis la poignée',()=>{
  const origin={x:120,y:150,handle:true};
  assert.ok(swipeDismiss(origin,124,201,125));
  assert.equal(swipeDismiss(origin,124,201,320),false);
  assert.equal(swipeDismiss(origin,220,201,125),false);
  assert.equal(swipeDismiss({...origin,handle:false},124,300,120),false);
});
test('ne pas réserver une image pour une URL absente ou générique',()=>{
  const {usablePhoto}=require('../app.js');
  for(const url of ['', 'https://example.be/no-image.png','https://example.be/placeholder_001.jpg','https://example.be/blank.gif']){
    assert.equal(usablePhoto(url),false);
  }
  assert.ok(usablePhoto('https://example.be/expo-2026.jpg'));
});
