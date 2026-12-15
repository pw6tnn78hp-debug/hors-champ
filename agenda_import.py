"""Agenda Brussels import, atomic snapshot, no secrets in output."""
import calendar, datetime as dt, json, pathlib, re, unicodedata, time
from html.parser import HTMLParser
from zoneinfo import ZoneInfo
from agenda import authenticate, request, BASE
ROOT=pathlib.Path(__file__).parent
ZIPS={1000,1020,1030,1040,1050,1060,1070,1080,1081,1082,1083,1090,1120,1130,1140,1150,1160,1170,1180,1190,1200,1210}
def mapping(v): return v if isinstance(v,dict) else {}
def records(v): return [v] if isinstance(v,dict) else [x for x in v if isinstance(x,dict)] if isinstance(v,list) else []
def tr(obj,key):
    t=mapping(mapping(obj).get('translations'))
    for lang in ('fr','en','nl'):
        v=t.get(lang)
        if isinstance(v,dict) and v.get(key): return v[key]
    return ''
def plain(v):
    class Parser(HTMLParser):
        def __init__(self): super().__init__(); self.parts=[]
        def handle_data(self,d): self.parts.append(d)
    p=Parser(); p.feed(str(v or '')); return ' '.join(' '.join(p.parts).split())
def norm(s): return ''.join(c for c in unicodedata.normalize('NFD',s.lower()) if not unicodedata.combining(c))
def category(labels):
    s=norm(' '.join(labels))
    rules={'Cinéma':r'cinema|film|projection','Scène':r'theatre|danse|spectacle|cirque|performance|humour','Festivals':r'festival','Art':r'exposition|art contemporain|photographie|galerie|beeldende','Artisanat':r'artisan|atelier|craft|design','Concerts':r'concert|musique|music|jazz|opera','Nuit':r'club|techno|nightlife|soiree|dj set'}
    return [k for k,v in rules.items() if re.search(v,s)] or ['Culture']
def labels(x):
    c=mapping(x.get('categories')); out=[]
    for part in ('main','others'):
        t=mapping(mapping(c.get(part)).get('translations'))
        v=t.get('fr') or t.get('en') or t.get('nl') or []
        out.extend([v] if isinstance(v,str) else [i for i in v if isinstance(i,str)] if isinstance(v,list) else [])
    return out
def date(v):
    try: return dt.date.fromisoformat(str(v)[:10])
    except ValueError: return None
def normalize(x,today,limit):
    if x.get('is_canceled') or x.get('id') is None: return []
    place=x.get('place') or {}
    try: zip_code=int(tr(place,'address_zip'))
    except (ValueError,TypeError): return []
    if zip_code not in ZIPS: return []
    title=plain(tr(x,'name'))
    if not title: return []
    labs=labels(x); cats=category(labs); venue=plain(tr(place,'name'))
    tags=list(dict.fromkeys([norm(t) for t in labs+cats+[venue] if t]))
    url=next((v for v in [tr(x,'boxoffice_url'),tr(x,'website'),tr(x,'agenda_url')] if isinstance(v,str) and v.startswith(('https://','http://'))),'')
    base=dict(title=title,venue=venue,categories=cats,tags=tags,url=url,price=0 if x.get('is_free') else None,description=plain(tr(x,'shortdescr'))[:500],source='agenda.brussels',soldout=bool(x.get('is_soldout')),performers=plain(tr(x,'performers')),city=plain(tr(place,'address_city')))
    out=[]
    def add(a,b,h='',sold=False):
        if not a or not b or b<today or a>limit or b<a: return
        out.append(dict(base,id=f"agenda-{x['id']}-{a}-{h}",start=str(a),end=str(b),time=h,soldout=base['soldout'] or sold))
    weeks=records(x.get('weekschema'))
    valid=[w for w in weeks if date(w.get('date_start')) and date(w.get('date_end'))]
    if valid:
        for week in valid:
            add(date(week['date_start']),date(week['date_end']))
    else:
        dates=records(x.get('dates'))
        for d in dates:
            if d.get('is_canceled'): continue
            a=date(d.get('day')); h=str(d.get('start') or '')
            h=h[:5] if re.match(r'^\d\d:\d\d',h) else ''
            add(a,a,h,bool(d.get('is_soldout')))
        if not dates: add(date(x.get('date_start')),date(x.get('date_end') or x.get('date_start')))
    return out
def main():
    today=dt.datetime.now(ZoneInfo('Europe/Brussels')).date()
    m=today.month+5+1; y=today.year+m//12; m=m%12+1
    limit=dt.date(y,m,min(today.day,calendar.monthrange(y,m)[1]))
    token=authenticate(); print('OAuth OK')
    page=1; seen=set(); out={}
    while True:
        response=request(BASE+'/events?page='+str(page),token=token)['response']
        if int(response['page'])!=page: raise RuntimeError('Pagination mismatch')
        rows=response['results']['event']
        for x in records(rows):
            if x.get('id') is None: continue
            seen.add(x['id'])
            for e in normalize(x,today,limit): out[e['id']]=e
        if page>=int(response['pageCount']): break
        if page>=1000: raise RuntimeError('Pagination safety limit')
        page+=1; time.sleep(.3)
    if not out: raise RuntimeError('Empty normalized collection; keeping previous snapshot')
    print(f'Pages={page} unique API events={len(seen)} normalized={len(out)}')
    target=ROOT/'events.json'; tmp=target.with_suffix('.tmp')
    tmp.write_text(json.dumps(dict(events=sorted(out.values(),key=lambda e:(e['start'],e['id'])),sources={'agenda.brussels':{'ok':True,'count':len(out)}},updated_at=dt.datetime.now(dt.timezone.utc).isoformat()),ensure_ascii=False))
    tmp.replace(target)
def self_test():
    today=dt.date(2027,1,1); limit=dt.date(2027,7,1)
    x={'id':1,'translations':{'fr':{'name':'Test'}},'place':{'translations':{'fr':{'address_zip':1000}}}}
    for week in ({'date_start':'2027-01-02','date_end':'2027-01-03'},[{'date_start':'2027-01-02','date_end':'2027-01-03'}]):
        assert len(normalize(dict(x,weekschema=week),today,limit))==1
    assert len(normalize(dict(x,weekschema=[],dates=[{'day':'2027-01-02','start':'19:00'}]),today,limit))==1
if __name__=='__main__':
    self_test()
    main()

