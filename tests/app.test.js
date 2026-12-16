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
test('geste ample et vertical depuis la poignée',()=>{
  const origin={x:120,y:150,handle:true};
  assert.ok(!swipeDismiss(origin,124,201,125));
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

const {facetMatch,localRewrite,pollDate,profileKey,accountClient}=require('../app.js');
test('lieux et genres tolèrent espaces, variantes et ordre des mots',()=>{
  for(const name of ['UGC ','u.g.c.','brouckere ugc','U G C'])assert.ok(facetMatch('UGC de Brouckère',name));
  assert.ok(facetMatch('Science-fiction','sci fi','sf'));
  assert.ok(!facetMatch('UGC Toison d’Or','Kinepolis'));
  assert.deepEqual(parseSearch('à l’UGC ',date).words,['ugc']);
});
test('reformulation sur appareil sans perdre le lieu, le prix ou la date',()=>{
  assert.equal(localRewrite('se faire une toile vendredi soir'),'film vendredi soir');
  const f=parseSearch(localRewrite('Je voudrais me faire une toile vendredi soir à l’UGC pour moins de 15 euros'),date);
  assert.deepEqual([f.cats,f.words,f.strict,f.max,f.from,f.evening],[['Cinéma'],['ugc'],true,15,'2026-12-18',true]);
  assert.equal(localRewrite('pas envie de se faire une toile'),'');
  assert.equal(localRewrite('écouter de la musique live samedi'),'concert samedi');
});
test('date du sondage pour séance et exposition en cours',()=>{
  assert.equal(pollDate({sessions:[{start:'2027-04-20',end:'2027-04-20',time:'19:15'}]},date),'20/04 · 19:15');
  assert.equal(pollDate({sessions:[{start:date,end:'2027-01-15'}]},date),'Jusqu’au 15/01');
});
test('ancien profil préservé et nouveaux profils distincts',()=>{
  assert.equal(profileKey(''),'hc-v2-profile');
  assert.notEqual(profileKey('a'.repeat(36)),profileKey('b'.repeat(36)));
  assert.equal(accountClient(null),null);
});
test('compte distant simulé, refus du conflit et de l’écriture après fermeture',async()=>{
  const calls=[],reply=[{}, {access_token:'token',user:{id:'xyz'}},[{revision:2,payload:{saved:[]}}],[]];
  const api=accountClient({url:'https://demo.supabase.co',key:'sb_publishable_test'},async(url,params)=>{
    calls.push({url,params});return {ok:true,json:async()=>reply.shift()};
  });
  await api.request('test@example.invalid');
  assert.deepEqual(await api.verify('test@example.invalid','000000'),{saved:[]});
  await assert.rejects(api.save({saved:[]}),/conflict/);
  assert.match(calls[3].url,/owner=eq.xyz&revision=eq.2/);
  api.close();await assert.rejects(api.save({}));
  assert.equal(calls.length,4);
});
test('un petit geste ne ferme pas la fiche',()=>{
  const s={x:100,y:300,handle:true};
  assert.ok(!swipeDismiss(s,126,262,170));
  assert.ok(swipeDismiss(s,126,210,170));
  assert.ok(swipeDismiss(s,120,190,420));
  assert.ok(!swipeDismiss({...s,handle:false},100,170,100));
});

test('séance UGC datée et version linguistique conservée',()=>{
  const film=prepare({...e,venue:'UGC de Brouckère',categories:['Cinéma'],sessions:[{start:'2026-12-18',time:'20:15',version:'VO ST FR/NL'}]});
  const result=select(new Map([[film.id,film]]),state,{cat:'Tous',period:'all',query:'film vendredi soir UGC',date});
  assert.equal(result[0].s.version,'VO ST FR/NL');
});
const v52=require('../app.js');
test('overnight and estimated conflict',()=>{
 const a={start:date,time:'23:30',finish:'01:00'},next={start:'2026-12-16',time:'00:30'};
 assert.equal(v52.overlap(a,next),'Chevauchement');
 assert.match(v52.overlap({...a,finish:''},next),/possible/);
 assert.equal(v52.overlap(a,{...next,time:'01:00'}),'');
});
test('artist whole name and accents',()=>{
 assert.equal(v52.artistHits(index,'Chloe',date).length,2);
 assert.equal(v52.artistHits(index,'Chlo',date).length,0);
});
test('same screening version required',()=>{
 const s={variants:[{version:'VF'},{version:'VOSTFR'}]};
 assert.ok(v52.matchesLanguage(s,['VO','ST FR']));
 assert.ok(!v52.matchesLanguage(s,['FR','ST FR']));
});
test('mood classification',()=>{
 const q=v52.parseSearch('envie de rire samedi',date);
 assert.equal(v52.moodScore(prepare({...e,title:'Comédie'}),q.moods),1);
 assert.equal(v52.moodScore(prepare(e),q.moods),0);
});
test('French intent while typing keeps results and offers completions',()=>{
 for(const query of ['J’ai envie','j ai envie de',"j'ai envie d’",'je cherche une','j’ai envie de ri']){
   assert.deepEqual(list({query}),list(),query);
   assert.ok(v52.parseSearch(query,date).suggestions.includes('rire'));
 }
});
test('intent keeps real terms, budget and dates',()=>{
 assert.deepEqual(list({query:'je voudrais écouter du jazz'}),list({query:'jazz'}));
 for (const [phrase,query] of [['j’ai envie de voir un film vendredi soir','film vendredi soir'],['j’ai envie de sortir ce soir','ce soir'],['je cherche une expo d’art à Ixelles à moins de 15 €','expo à Ixelles moins de 15 €'],['j’ai envie de faire la fête','faire la fête']]){
  assert.deepEqual(v52.parseSearch(phrase,date),v52.parseSearch(query,date));
 }
});
test('conversational expressions preserve other filters',()=>{
 for(const [phrase,query] of [['« J’ai envie de me faire une toile vendredi soir »','film vendredi soir'],['j’ai envie de voir de l’art','expo'],['je voudrais écouter de la musique live','concert']]){
  assert.deepEqual(v52.parseSearch(phrase,date),v52.parseSearch(query,date));
 }
});
test('price display distinguishes published ranges, lower bounds and explicit free entry',()=>{
 const {fareLabel}=v52;
 assert.equal(fareLabel({price:null}),'Tarif à vérifier');
 assert.equal(fareLabel({price:0}),'Gratuit');
 assert.equal(fareLabel({price:18}),'18 €');
 assert.equal(fareLabel({fareMin:10}),'Dès 10 €');
 assert.equal(fareLabel({fareMin:12,fareMax:24}),'12 € à 24 €');
});
test('only a published upper bound guarantees budget',()=>{
 const {matchesBudget:fits}=v52, f={max:15},s={fareMin:12,fareMax:24};
 assert.equal(fits(s,f,false),false);
 assert.equal(fits(s,f,true),true);
 assert.equal(fits(s,{max:10},true),false);
 assert.equal(fits(s,{max:24},false),true);
 assert.equal(fits(s,{max:24,strict:true},false),false);
 assert.equal(fits({fareMin:8},f,false),false);
 assert.equal(fits({fareMin:8},{onlyFree:true,max:null},true),false);
});
test('upgrade leaves original favourites, likes and plans recoverable per device',()=>{
 const key=v52.profileKey(''), raw=JSON.stringify({...state,saved:['a'],liked:['b'],plans:[{id:'a',start:date,time:'20:00'}]});
 const map=new Map([[key,raw]]);
 const store={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
 v52.preserveProfile(store,key);
 assert.equal(map.get(key),raw);
 map.set(key,'{}');v52.preserveProfile(store,key);
 assert.equal(map.get(key+'-before-v05'),raw);
});
