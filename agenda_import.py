"""Agenda Brussels import, atomic snapshot, no secrets in output."""
import datetime as dt, pathlib, re, time
from catalogue import horizon, pack, valid_url, write_snapshot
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
def flag(v):
    return str(v).strip().lower() in ('true', '1', 'yes')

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
    if flag(x.get('is_canceled')) or x.get('id') is None: return []
    place=x.get('place') or {}
    try: zip_code=int(tr(place,'address_zip'))
    except (ValueError,TypeError): return []
    if zip_code not in ZIPS: return []
    title=plain(tr(x,'name'))
    if not title: return []
    labs=labels(x); venue=plain(tr(place,'name'))
    url=next((v for v in [tr(x,'boxoffice_url'),tr(x,'website'),tr(x,'agenda_url')] if isinstance(v,str) and valid_url(v)),'')
    base=dict(title=title,venue=venue,labels=labs,url=url,price=0 if flag(x.get('is_free')) else None,description=plain(tr(x,'shortdescr'))[:500],source='agenda.brussels',soldout=flag(x.get('is_soldout')),performers=plain(tr(x,'performers')),city=plain(tr(place,'address_city')))
    out=[]
    def add(a,b,h='',sold=False):
        if not a or not b or b<today or a>limit or b<a: return
        out.append(dict(base,id=f"agenda-{x['id']}-{a}-{h}",start=str(a),end=str(b),time=h,soldout=base['soldout'] or sold))
    weeks=records(x.get('weekschema'))
    dates=records(x.get('dates'))
    valid=[w for w in weeks if date(w.get('date_start')) and date(w.get('date_end'))]
    if any(date(d.get('day')) for d in dates):
        for d in dates:
            if flag(d.get('is_canceled')): continue
            a=date(d.get('day'))
            h=str(d.get('start') or '')
            h=h[:5] if re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?',h) else ''
            add(a,a,h,flag(d.get('is_soldout')))
    elif valid:
        for week in valid:
            if not flag(week.get('is_canceled')):
                add(date(week['date_start']),date(week['date_end']))
    elif not dates and not weeks:
        add(date(x.get('date_start')),date(x.get('date_end') or x.get('date_start')))
    return out
def main():
    today=dt.datetime.now(ZoneInfo('Europe/Brussels')).date()
    limit=horizon(today)
    token=authenticate(); print('OAuth OK')
    page=1; seen=set(); out={}; total=None
    while True:
        response=request(BASE+'/events?page='+str(page),token=token)['response']
        if int(response['page'])!=page: raise RuntimeError('Pagination mismatch')
        rows=response['results']['event']
        if total is None: total=int(response['pageCount'])
        if total != int(response['pageCount']) or not records(rows):
            raise RuntimeError('Incomplete pagination')
        for x in records(rows):
            if x.get('id') is None: continue
            seen.add(x['id'])
            for e in normalize(x,today,limit): out[e['id'],e['end']]=e
        if page>=int(response['pageCount']): break
        if page>=1000: raise RuntimeError('Pagination safety limit')
        page+=1; time.sleep(.3)
    if not out: raise RuntimeError('Empty normalized collection; keeping previous snapshot')
    print(f'Pages={page} unique API events={len(seen)} normalized={len(out)}')
    data=pack(out.values(),today,dt.datetime.now(dt.timezone.utc).isoformat())
    write_snapshot(ROOT/'events.json',data)

def self_test():
    today=dt.date(2027,1,1); limit=dt.date(2027,7,1)
    x={'id':1,'translations':{'fr':{'name':'Test'}},'place':{'translations':{'fr':{'address_zip':1000}}}}
    for week in ({'date_start':'2027-01-02','date_end':'2027-01-03'},[{'date_start':'2027-01-02','date_end':'2027-01-03'}]):
        assert len(normalize(dict(x,weekschema=week),today,limit))==1
    assert len(normalize(dict(x,weekschema=[],dates=[{'day':'2027-01-02','start':'19:00'}]),today,limit))==1
if __name__=='__main__':
    self_test()
    main()

