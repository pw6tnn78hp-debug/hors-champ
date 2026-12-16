"""Brussels venue calendars. No credentials, image or description scraping."""
from datetime import date,timedelta
from html.parser import HTMLParser
from urllib import request,robotparser,error,parse
from pathlib import Path
import re, json, hashlib, time
from catalogue import key,valid_url,horizon

ROOT=Path(__file__).parent
SITES={
 'Cinéma Galeries':('https://galeries.be/fr/agenda/','Cinéma','Bruxelles'),
 'Fuse':('https://www.fuse.be/events','Nuit','Bruxelles'),
 'Recyclart':('https://recyclart.be/fr/agenda','Culture','Molenbeek-Saint-Jean'),
 'Xavier Hufkens':('https://www.xavierhufkens.com/exhibitions','Art','Bruxelles'),
 'CINEMATEK':('https://www.cinematek.be/en/programma/directors-chair','Cinéma','Bruxelles'),
 'Botanique':('https://botanique.be/fr/concerts','Concerts','Saint-Josse-Ten-Noode'),
 'Almine Rech':('https://www.alminerech.com','Art','Ixelles')}
MULTIPLEX={
 'UGC de Brouckère':('https://www.ugc.be/cinema.html?id=2','Cinéma','Bruxelles'),
 'UGC Toison d’Or':('https://www.ugc.be/cinema.html?id=1','Cinéma','Ixelles'),
 'Kinepolis Bruxelles':('https://web.kinepolis.be/fr-FR/sites/Kinepolis-Brussel/KBRU','Cinéma','Bruxelles')}
SITES.update(MULTIPLEX)

def screenings(venue,html,today):
    """Only dated public screenings explicitly assigned to this venue."""
    from fares import Structured
    from datetime import datetime
    from zoneinfo import ZoneInfo
    page=Structured()
    page.feed(html)
    base=MULTIPLEX[venue][0]
    seen=set()
    while page.nodes:
        item=page.nodes.pop()
        if isinstance(item,list):
            page.nodes.extend(item)
            continue
        if not isinstance(item,dict):continue
        for k in ('@graph','subEvent','event','itemListElement','item','mainEntity'):
            if k in item:page.nodes.append(item[k])
        if item.get('@type') not in ('ScreeningEvent','MovieScreening'):continue
        place=item.get('location')
        if not isinstance(place,dict) or alias(str(place.get('name','')))!=alias(venue):continue
        if 'Cancelled' in str(item.get('eventStatus')) or 'Postponed' in str(item.get('eventStatus')):continue
        start=str(item.get('startDate',''))
        if not re.match(r'^\d{4}-\d\d-\d\dT\d\d:\d\d',start):continue
        try:dt=datetime.fromisoformat(start.replace('Z','+00:00'))
        except ValueError:continue
        if dt.tzinfo:dt=dt.astimezone(ZoneInfo('Europe/Brussels'))
        if not today<=dt.date()<=today+timedelta(days=30):continue
        movie=item.get('workPresented')
        name=(movie.get('name') if isinstance(movie,dict) else None) or item.get('name')
        if not isinstance(name,str) or not name.strip():continue
        link=parse.urljoin(base,str(item.get('url') or ''))
        if parse.urlsplit(link).netloc!=parse.urlsplit(base).netloc or not link.startswith('https://'):link=base
        ident=(key(name),dt.date(),dt.strftime('%H:%M'))
        if ident in seen:continue
        seen.add(ident)
        yield dict(title=clean(name),venue=venue,start=str(dt.date()),time=ident[2],page=link)

AGENT='HorsChamp/0.4 (+https://pw6tnn78hp-debug.github.io/hors-champ/)'
class LocalOnly(request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None

def read(url):
    req=request.Request(url,headers={'User-Agent':AGENT})
    with request.build_opener(LocalOnly()).open(req,timeout=10) as r:
        raw=r.read(2000001)
        if len(raw)>2000000: raise ValueError('size')
        return raw.decode('utf8','replace')

from functools import lru_cache

@lru_cache(maxsize=32)
def policy(origin):
    robots=robotparser.RobotFileParser()
    try: rules=read(origin+'/robots.txt')
    except error.HTTPError as ex:
        if ex.code!=404: raise
        rules=''
    robots.parse(rules.splitlines())
    return robots

def fetch(url):
    robots=policy('https://'+parse.urlsplit(url).netloc)
    if not robots.can_fetch(AGENT,url): raise ValueError('robots')
    delay=max(1,robots.crawl_delay(AGENT) or 0)
    if delay>15: raise ValueError('delay')
    time.sleep(delay)
    return read(url)

class Listings(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links=[];self.words=[];self.skip=False;self.anchor=None
    def handle_starttag(self,tag,attrs):
        if tag in ('style','script','noscript'): self.skip=True
        if tag=='a': self.anchor=(len(self.words),dict(attrs).get('href') or '')
    def handle_data(self,d):
        if not self.skip and d.strip():self.words.append(d.strip())
    def handle_endtag(self,tag):
        if tag in ('style','script','noscript'):self.skip=False
        if tag=='a' and self.anchor:
            i,href=self.anchor
            self.links.append((i,len(self.words),href))
            self.anchor=None

def clean(s):return ' '.join(s.replace(chr(8203),'').split())
def calendar(venue,html,today):
    p=Listings();p.feed(html)
    base=SITES[venue][0]
    months='janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre'.split()
    eng='january february march april may june july august september october november december'.split()
    weekdays='lundi mardi mercredi jeudi vendredi samedi dimanche'.split()
    def next_day(d,m,w):
        for y in (today.year,today.year+1):
            day=date(y,m,int(d))
            if today<=day<=horizon(today) and day.weekday()==w:return day.isoformat()
    for i,j,href in p.links:
        url=valid_url(parse.urljoin(base,href))
        if not url or parse.urlsplit(url).netloc!=parse.urlsplit(base).netloc:continue
        title=clean(' '.join(p.words[i:j]))
        if not 2<=len(title)<=180 or re.search('annul|cancel|complet|sold out',title,re.I):continue
        before=clean(' '.join(p.words[max(0,i-350):i]))
        after=clean(' '.join(p.words[j:j+10]))
        row=dict(venue=venue,title=title,page=url)
        try:
            if venue=='Botanique' and '/fr/concert/' in url:
                m=re.search(r'(\d{1,2}) (jan|fev|mar|avr|mai|juin|juil|aou|sep|oct|nov|dec)[a-z]* (20\d{2})[^0-9]{0,80}$',key(before))
                if m:
                    mon='jan fev mar avr mai juin juil aou sep oct nov dec'.split().index(m[2])+1
                    yield dict(row,start=str(date(int(m[3]),mon,int(m[1]))))
            elif venue=='Fuse' and '/events/' in url and title.lower().startswith('fuse presents'):
                m=re.search(r'(Mon|Tue|Wed|Thu|Fri|Sat|Sun) (\d{1,2}) ([A-Z][a-z]{2})$',before)
                if m:
                    day=next_day(m[2],[a[:3] for a in eng].index(m[3].lower())+1,'Mon Tue Wed Thu Fri Sat Sun'.split().index(m[1]))
                    if day:yield dict(row,start=day)
            elif venue=='Cinéma Galeries' and '/fr/' in url:
                days=re.findall(r'\b('+'|'.join(weekdays)+r') (\d{1,2}) ([a-z]+)',key(before))
                hour=re.search(r'Salle \d+ (\d\d:\d\d)[^:]{0,40}$',before)
                if days and hour:
                    w,d,m=days[-1]
                    day=next_day(d,months.index(m)+1,weekdays.index(w))
                    if day:yield dict(row,start=day,time=hour[1])
            elif venue=='Recyclart' and '/fr/agenda/' in url:
                m=re.fullmatch(r'(.+?) (\d{2})\.(\d{2})\.(\d{2})',title)
                if m and not re.search('agenda|reports|form|newsletter|permanence| > ',title,re.I):
                    row.update(title=m[1],start=date(2000+int(m[4]),int(m[3]),int(m[2])).isoformat())
                    if re.search(r'dj set|club night|nightlife|sound system|party',m[1],re.I):row['category']='Nuit'
                    yield row
            elif venue=='Xavier Hufkens' and re.search('/(artists|exhibitions)/',url):
                m=re.match(r'(\d+) (\w+)\s*[^\w\s]\s*(\d+) (\w+) (20\d\d) (Van Eyck|Rivoli|St-Georges)',after)
                if m:
                    a,b=[eng.index(m[k].lower())+1 for k in (2,4)]
                    yield dict(row,start=str(date(int(m[5])-(a>b),a,int(m[1]))),end=str(date(int(m[5]),b,int(m[3]))),address=m[6],page=base)
        except (ValueError,IndexError):continue

def alias(name):
    k=key(name)
    k=k.replace('kinepolis brussels','kinepolis bruxelles').replace('ugc brouckere','ugc de brouckere').replace('ugc toison dor','ugc toison d or')
    return {'le botanique':'botanique','fuse brussels':'fuse','cinematheque royale de belgique':'cinematek',
            'galeries':'cinema galeries','cinema des galeries':'cinema galeries','galerie almine rech':'almine rech'}.get(k,k)

def merge(data,items,today):
    stats={'added':0,'matched':0,'sessions':0,'ambiguous':0}
    by={}
    for e in data['events']:by.setdefault(alias(e['venue']),[]).append(e)
    for r in items:
        v=r['venue'];start=r['start'];end=r.get('end',start);hour=r.get('time','')
        if not str(today)<=end or start>str(horizon(today)) or end<start:continue
        if hour and not re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d',hour):continue
        url=valid_url(r['page'])
        if not url or parse.urlsplit(url).netloc!=parse.urlsplit(SITES[v][0]).netloc:continue
        cat=r.get('category',SITES[v][1]);title=r['title']
        pool=by.setdefault(alias(v),[])
        names={key(n) for n in [title,*r.get('aliases',[])]}
        def overlaps(e):return any(s['start']<=end and s.get('end',s['start'])>=start for s in e['sessions'])
        same=[e for e in pool if key(e['title']) in names and (overlaps(e) or cat=='Cinéma')]
        if not same:
            # One room programme per Fuse night. Never merge unrelated parallel concerts.
            same=[e for e in pool if overlaps(e) and (cat!='Cinéma' and url==e.get('page') and url!=SITES[v][0] or
                v=='Xavier Hufkens' and len(key(e['title']))>6 and key(e['title']) in key(title))]
        if len(same)>1:
            stats['ambiguous']+=1;continue
        if same:
            e=same[0];stats['matched']+=1
        else:
            if v in ('Fuse','Recyclart','Botanique') and any(overlaps(e) and
                    (v=='Fuse' or key(e['title']).startswith(key(title)+' ') or
                     key(title).startswith(key(e['title'])+' ')) for e in pool):

                stats['ambiguous']+=1;continue
            if any(overlaps(e) and (key(e['title']).replace(' ','')==key(title).replace(' ','') or
                cat=='Cinéma' and hour and any(s['start']==start and s.get('time')==hour for s in e['sessions']) and
                (key(title) in key(e['title']) or key(e['title']) in key(title))) for e in pool):
                stats['ambiguous']+=1;continue
            uid=hashlib.sha256((alias(v)+'|'+key(title)+('' if cat=='Cinéma' else start)).encode()).hexdigest()[:24]
            e=dict(id='hc-'+uid,title=title,venue=v,city=SITES[v][2],categories=[cat],tags=r.get('tags',[]),
                   address=r.get('address',''),description=r.get('note',''),sessions=[],price=None,page=url,url=url)
            data['events'].append(e);pool.append(e);stats['added']+=1
        if not r.get('listing'):e['direct']=v
        if r.get('note'):e['directNote']=r['note']
        slots=[s for s in e['sessions'] if s['start']<=end and s.get('end',s['start'])>=start]
        if start==end and hour:slots=[s for s in slots if s.get('time','') in ('','00:00',hour)]
        if not slots:
            slot=dict(start=start,time=hour,page=url,url=url,price=r.get('price'),soldout=False,tickets='')
            if start!=end:slot['end']=end
            e['sessions'].append(slot);slots=[slot];stats['sessions']+=1
        for s in slots:
            if r.get('listing') and start==s['start']==s.get('end',s['start']):
                s.update(version=r['version'],listing=r['listing'])
            if url!=SITES[v][0] or not s.get('page',e.get('page')):s['page']=url
            if hour and s.get('end',s['start'])==start==s['start'] and not s.get('time'):s['time']=hour
            if 'price' in r and s.get('price',e.get('price')) is None:s['price']=r['price']
        e['sessions'].sort(key=lambda s:(s['start'],s.get('time','')))
    data.setdefault('sources',{})['direct']=stats
    return stats

def selected_shows(root):
    path=root/'cinema-week.json'
    if not path.exists():return
    for movie in json.loads(path.read_text()):
        venue=movie['venue']
        for day,hour,version in movie['sessions']:
            yield dict(venue=venue,title=movie['title'],page=MULTIPLEX[venue][0],
                       start=day,time=hour,version=version,listing=movie['source'])

def enrich(data,today,live=False,root=ROOT):
    source=root/'direct.json'
    if not source.exists():return data
    items=json.loads(source.read_text())
    status={}
    if live:
        for venue in ('Cinéma Galeries','Fuse','Recyclart','Xavier Hufkens','Botanique'):
            try:
                rows=list(calendar(venue,fetch(SITES[venue][0]),today))[:150]
                status[venue]=len(rows)
                items.extend(rows)
            except Exception as ex:status[venue]=type(ex).__name__
        for venue,(url,*_) in MULTIPLEX.items():
            try:
                rows=list(screenings(venue,fetch(url),today))[:300]
                status[venue]=len(rows)
                items.extend(rows)
            except Exception as ex:status[venue]=type(ex).__name__
    if not live:items.extend(selected_shows(root))
    stats=merge(data,items,today)
    stats['calendars']=status
    return data
