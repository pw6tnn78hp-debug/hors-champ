"""Conservative admission prices. No general crawling or third-party redirects."""
import json,re
from html.parser import HTMLParser
from urllib.parse import urlsplit
from catalogue import key

AMOUNT=r'([0-9]{1,3}(?:[.,][0-9]{1,2})?)'
LABEL=r"\b(?:plein tarif|tarif (?:plein|normal|unique|standard)|prix (?:normal|standard)|standard price|basisprijs|normaal tarief|entr[ée]e|tarifs?|prix|admission|toegang|tickets?)\b"
FARE=re.compile(LABEL+r'\s*(?:de\s+|[:=-]\s*)?(?:€\s*'+AMOUNT+'|'+AMOUNT+r'\s*(?:€|euros?\b))',re.I)
def admission(text):
    text=' '.join(text.split())
    found=set()
    for m in FARE.finditer(text):
        before=text[max(0,m.start()-26):m.start()]
        after=text[m.end():m.end()+45]
        if re.search(r'(enfant|réduit|membre|abonn|étudiant|prévente|groupe|suggest|donation|supplément)\W*$',before,re.I):continue
        if re.match(r'\s*(?:[+–-]|à\s*\d|(?:/|par)\s*(?:\d|mois|an\b|groupe)|pour (?:le|la|les|\d)|(?:par )?(?:mois|enfants?|membres?|réduit|étudiant|hors frais)|\d)',after,re.I):continue
        if re.search(r'au\s*$',before,re.I) or re.search(r'koekelberg|résidents?|habitants?|à partir du|pour l.ensemble|entrée au musée',after,re.I):continue
        if re.match(r'\s*(?:\*|\||/\s*\d|(?:à|et)\s*€)',after,re.I):continue
        value=float((m[1] or m[2]).replace(',','.'))
        if value>0:found.add(value)
    return found.pop() if len(found)==1 else None

class Structured(HTMLParser):
    def __init__(self):
        super().__init__()
        self.active=False
        self.nodes=[]
    def handle_starttag(self,tag,attrs):
        self.active=tag=='script' and dict(attrs).get('type')=='application/ld+json'
    def handle_data(self,data):
        if self.active:
            try:self.nodes.append(json.loads(data))
            except ValueError:pass

def offers(html,title,start):
    page=Structured()
    page.feed(html)
    values=set()
    while page.nodes:
        item=page.nodes.pop()
        if isinstance(item,list):
            page.nodes.extend(item)
            continue
        if not isinstance(item,dict):continue
        if '@graph' in item:page.nodes.append(item['@graph'])
        if not str(item.get('@type')).endswith('Event') or key(str(item.get('name')))!=key(title):continue
        if str(item.get('startDate',''))[:10]!=start:continue
        rows=item.get('offers',[])
        if not rows:
            amount=admission(str(item.get('description','')))
            if amount:values.add(amount)
        for row in rows if isinstance(rows,list) else [rows]:
            if not isinstance(row,dict) or row.get('priceCurrency')!='EUR':continue
            if re.search('reduced|réduit|child|enfant|student|membre|lidgeld|abonn',str(row.get('name','')),re.I):continue
            raw=str(row.get('price',''))
            if re.fullmatch(AMOUNT,raw):values.add(float(raw.replace(',','.')))
    return values.pop() if len(values)==1 and 0 not in values else None

def fill(data,today,sites,fetch,previous):
    hosts={urlsplit(v[0]).netloc for v in sites.values()}|{'www.visit.brussels','visit.brussels'}
    cache={}
    for e in previous.get('events',[]):
        for s in e['sessions']:
            meta=s.get('fareSource')
            if meta and 0<=(today-meta['day'])<7:
                cache[e['id'],s['start'],meta['url']]=s['price'],meta
    pending={}
    for e in data['events']:
        price=admission(' '.join(e.get(k,'') for k in ('description','full','directNote')))
        for s in e['sessions']:
            if s.get('price',e.get('price')) is not None:continue
            if price is not None:
                s['price']=price
                continue
            if not fetch:continue
            urls=[]
            for field in ('page','agenda'):
                url=s.get(field,e.get(field,'')) or ''
                parts=urlsplit(url)
                if parts.scheme=='https' and parts.netloc in hosts and parts.path.strip('/') and url not in urls:urls.append(url)
            for url in urls:
                hit=cache.get((e['id'],s['start'],url))
                if hit:
                    s['price'],s['fareSource']=hit
                    break
            else:
                for i,url in enumerate(urls):pending.setdefault(url,[]).append((i,e,s))
    # Rotate through missing prices, preferring the organizer. Never retry a URL this run.
    count=0
    blocked=set()
    import hashlib
    def order(url):
        i,e,s=pending[url][0]
        return i,hashlib.sha256((str(today)+url).encode()).digest()
    for url in sorted(pending,key=order):
        if count>=6:break
        host=urlsplit(url).netloc
        if host in blocked or all(s.get('price') is not None for _,e,s in pending[url]):continue
        count+=1
        try:
            html=fetch(url)
            for _,e,s in pending[url]:
                if s.get('price') is not None:continue
                value=offers(html,e['title'],s['start'])
                if value is not None:
                    s.update(price=value,fareSource=dict(url=url,day=today))
        except Exception:
            blocked.add(host)
