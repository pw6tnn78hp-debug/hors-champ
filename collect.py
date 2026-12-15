"""Conservative structured event collector. No inferred dates or prices."""
import datetime as dt, hashlib, json, pathlib, re, urllib.request, urllib.parse, urllib.robotparser
from html.parser import HTMLParser
from zoneinfo import ZoneInfo
ROOT=pathlib.Path(__file__).parent
AGENT='HorsChampPersonal/0.2'
class Structured(HTMLParser):
    def __init__(self):
        super().__init__(); self.active=False; self.buf=[]; self.objects=[]
    def handle_starttag(self,tag,attrs):
        if tag=='script' and dict(attrs).get('type','').lower()=='application/ld+json':
            self.active=True; self.buf=[]
    def handle_data(self,data):
        if self.active: self.buf.append(data)
    def handle_endtag(self,tag):
        if tag=='script' and self.active:
            self.active=False
            try: self.objects.append(json.loads(''.join(self.buf)))
            except ValueError: pass
def walk(x):
    if isinstance(x,list):
        for v in x: yield from walk(v)
    elif isinstance(x,dict):
        types=x.get('@type',[])
        if isinstance(types,str): types=[types]
        if any(t.endswith('Event') for t in types if isinstance(t,str)): yield x
        for v in x.values():
            if isinstance(v,(dict,list)): yield from walk(v)
def parse_date(s):
    d=dt.datetime.fromisoformat(s.replace('Z','+00:00'))
    if d.tzinfo: d=d.astimezone(ZoneInfo('Europe/Brussels'))
    return d.date().isoformat(), d.strftime('%H:%M') if 'T' in s else ''
def normalize(x,s):
    if str(x.get('eventStatus','')).endswith(('EventCancelled','EventPostponed')): return None
    title=x.get('name'); raw=x.get('startDate')
    if not isinstance(title,str) or not isinstance(raw,str): return None
    start,time=parse_date(raw); end=parse_date(x.get('endDate') or raw)[0]
    url=urllib.parse.urljoin(s['url'],x.get('url') or s['url'])
    if urllib.parse.urlparse(url).scheme not in ('http','https'): return None
    location=x.get('location') or {}
    venue=location.get('name') if isinstance(location,dict) else None
    venue=venue if isinstance(venue,str) else s['venue']
    key=hashlib.sha256((title.casefold().strip()+'|'+start+'|'+time+'|'+venue.casefold()).encode()).hexdigest()[:24]
    return dict(id=key,title=title,start=start,end=max(start,end),time=time,venue=venue,categories=[s['category']],tags=[s['category'].lower(),s['name'].lower()],url=url,price=None,description='',source=s['name'])
def fetch(url):
    req=urllib.request.Request(url,headers={'User-Agent':AGENT})
    with urllib.request.urlopen(req,timeout=25) as response:
        return response.read(4000000).decode('utf-8','replace')
def collect(s):
    url=s['url']; robots=urllib.robotparser.RobotFileParser()
    robots.set_url(urllib.parse.urljoin(url,'/robots.txt')); robots.read()
    if not robots.can_fetch(AGENT,url): raise ValueError('robots.txt interdit')
    p=Structured(); p.feed(fetch(url)); result=[]
    for obj in p.objects:
        for x in walk(obj):
            try:
                e=normalize(x,s)
                if e: result.append(e)
            except (ValueError,TypeError,AttributeError): continue
    today=dt.datetime.now(ZoneInfo('Europe/Brussels')).date().isoformat()
    result=[e for e in result if e['end']>=today]
    if not result: raise ValueError('Aucun événement futur JSON-LD exploitable')
    return result
def main():
    old=json.loads((ROOT/'events.json').read_text()).get('events',[])
    today=dt.datetime.now(ZoneInfo('Europe/Brussels')).date().isoformat()
    out={e['id']:e for e in old if (e.get('end') or e['start'])>=today}
    status={}
    for s in json.loads((ROOT/'sources.json').read_text()):
        try:
            events=collect(s)
            for e in events:
                if e['end']>=today: out[e['id']]=e
            status[s['name']]={'ok':True,'count':len(events)}
        except Exception as exc:
            status[s['name']]={'ok':False,'error':str(exc)}
        print(s['name'],status[s['name']])
    (ROOT/'events.json').write_text(json.dumps({'events':sorted(out.values(),key=lambda e:(e['start'],e['id'])),'sources':status},ensure_ascii=False,indent=2)+'\n')
    if status and not any(s['ok'] and s['count'] for s in status.values()): raise SystemExit('Toutes les sources ont échoué; données antérieures conservées.')
if __name__=='__main__': main()
