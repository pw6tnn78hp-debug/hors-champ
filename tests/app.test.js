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
