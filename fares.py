"""Conservative admission prices. No general crawling or third-party redirects."""
import json,re
from html.parser import HTMLParser
from urllib.parse import urlsplit
from catalogue import key
from fare_sources import text_bounds,bounds,venue_quote,known,flagey,FLAGEY,MUSIC

AMOUNT=r'([0-9]{1,3}(?:[.,][0-9]{1,2})?)'
LABEL=r"\b(?:plein tarif|tarif (?:plein|normal|unique|standard)|prix (?:normal|standard)|standard price|prijs|basisprijs|normaal tarief|entr[ée]e|tarifs?|prix|admission|toegang|tickets?)\b"
FARE=re.compile(LABEL+r'\s*(?:de\s+|[:=-]\s*)?(?:€\s*'+AMOUNT+'|'+AMOUNT+r'\s*(?:€|euros?\b))',re.I)
def details(text):
    """Keep specific rates separate from the unconditional admission price."""
    text=' '.join(text.split())
    fields={}
    def add(name,v):
        value=float(v.replace(',','.'))
        if 0<value<=999:fields.setdefault(name,set()).add(value)
    for name,label in [
        ('Plein tarif',r'plein tarif|tarif plein|tarif normal|tarif standard|spectacle seul|standard admission|basisprijs|normale prijs'),
        ('Réduit',r'tarif réduit|réduit|reduced|kortingstarief'),
        ('Étudiants',r'étudiants?|students?|studenten'),
        ('Prévente',r'préventes?|presale|voorverkoop'),
        ('Sur place',r'sur place|sans réservation|at the door|aan de deur'),
        ('Dès',r'à partir de|vanaf|starting at')]:
        for m in re.finditer(r'\b(?:'+label+r')\s*[:=]?\s*(?:€\s*'+AMOUNT+r'|'+AMOUNT+r'\s*€)',text,re.I):
            if re.match(r'\s*(?:/|par mois|per maand|\+|à\s*\d|pour les|et\s*\d|–\s*\d)',text[m.end():],re.I):continue
            add(name,m[1] or m[2])
    for m in re.finditer(r'(?<![\d.,])'+AMOUNT+r'\s*€\s*\(?(?:tarif plein|plein tarif|tarif normal)\b',text,re.I):add('Plein tarif',m[1])
    for m in re.finditer(r'(?<![\d.,])'+AMOUNT+r'\s*€\s*\(?(?:tarif réduit|réduit)\b',text,re.I):add('Réduit',m[1])
    for m in re.finditer(r'(?<![\d.,])'+AMOUNT+r'\s*€\s+pour les (adultes|étudiants)\b',text,re.I):
        add('Adultes' if m[2].lower()=='adultes' else 'Étudiants',m[1])
    return {k:next(iter(v)) for k,v in fields.items() if len(v)==1}

def api_amount(item):
    """Only unambiguous EUR standard or full price. Never assume a currency."""
    values=set()
    rows=item.get('prices') or item.get('price') or []
    if isinstance(rows,dict):rows=[rows]
    if not isinstance(rows,list):return None
    for row in rows:
        if not isinstance(row,dict) or str(row.get('currency','')).upper()!='EUR':continue
        if key(str(row.get('type',''))) not in ('standard','normal','full','plein tarif'):continue
        raw=str(row.get('amount',''))
        if re.fullmatch(AMOUNT,raw):values.add(float(raw.replace(',','.')))
    return values.pop() if len(values)==1 and 0 not in values else None

def admission(text):
    text=' '.join(text.split())
    text=re.sub(r'\bprix unique\s*[:=]?\s*('+AMOUNT+r'\s*€)(?=\s+pour le film et le goûter\b)',r'Plein tarif \1.',text,flags=re.I)
    text=re.sub(r'\bentrée à (?=\d+(?:[.,]\d+)?\s*€ en espèces\b)','Entrée ',text,flags=re.I)
    text=re.sub(r'\bun seul ticket\s*\(\s*(€\s*\d+(?:[.,]\d+)?|\d+(?:[.,]\d+)?\s*€)\s*\)',r'Ticket \1',text,flags=re.I)
    text=re.sub(r'\b(?:standard ticket price|regular admission|normale toegangsprijs|standaardprijs)\b','Plein tarif',text,flags=re.I)
    found=set()
    if not re.search(r'€|\beuros?\b|\b(?:sauf|uniquement|réservé|moins de|condition|membres?|étudiants?|enfants?|consommation|contribution|donation|prix libre|sur invitation)\b',text,re.I):
        if re.search(r'\b(?:entrée (?:libre et )?gratuite|entrée libre|accès gratuit|free admission|gratis toegang)\s*(?:pour (?:tous|tout le monde))?\s*(?:$|[.!;]|[–-]\s)',text,re.I):return 0
    standard=re.findall(r'(?<![\d.,])([1-9]\d{0,2}(?:[.,]\d{1,2})?)\s*€\s*\(?(?:plein tarif|tarif (?:normal|plein)|plein\))\b',text,re.I)
    if standard:found.update(float(v.replace(',','.')) for v in standard)
    for m in FARE.finditer(text):
        before=text[max(0,m.start()-26):m.start()]
        after=text[m.end():m.end()+45]
        if re.search(r'(enfant|réduit|membre|abonn|étudiant|prévente|groupe|suggest|donation|supplément)\W*$',before,re.I):continue
        if re.match(r'\s*/\s*\d+(?:[.,]\d+)?\s*€\s*(?:tarif réduit|réduit|étudiant)',after,re.I):
            after=''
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
        self.title=[]
        self.visible=[]
        self.heading=False
        self.skip=False
    def handle_starttag(self,tag,attrs):
        if tag=='h1':self.heading=True
        if tag in ('script','style','noscript'):self.skip=True
        self.active=tag=='script' and dict(attrs).get('type')=='application/ld+json'
    def handle_endtag(self,tag):
        if tag=='h1':self.heading=False
        if tag in ('script','style','noscript'):self.active=self.skip=False
    def handle_data(self,data):
        if not self.skip:
            if self.heading:self.title.append(data)
            self.visible.append(data)
        if self.active:
            try:self.nodes.append(json.loads(data))
            except ValueError:pass


def offers(html,title,start,visible=False):
    return (quote(html,title,start,visible) or {}).get('price')

def quote(html,title,start,visible=False,host='',hour=''):
    page=Structured()
    page.feed(html)
    values=set()
    has_event=False
    minimum=False
    while page.nodes:
        item=page.nodes.pop()
        if isinstance(item,list):
            page.nodes.extend(item)
            continue
        if not isinstance(item,dict):continue
        if '@graph' in item:page.nodes.append(item['@graph'])
        if not str(item.get('@type')).endswith('Event'):continue
        has_event=True
        if key(str(item.get('name')))!=key(title):continue
        if str(item.get('startDate',''))[:10]!=start:continue
        stamp=str(item.get('startDate',''))
        if hour and len(stamp)>=16 and stamp[11:16]!=hour:continue
        rows=item.get('offers',[])
        if item.get('isAccessibleForFree') is True and not rows:return dict(price=0)
        if not rows:
            amount=admission(str(item.get('description','')))
            if amount is not None:values.add(amount)
        for row in rows if isinstance(rows,list) else [rows]:
            if not isinstance(row,dict):continue
            spec=row.get('priceSpecification')
            if isinstance(spec,dict) and 'price' not in row and 'lowPrice' not in row:
                if spec.get('eligibleQuantity') or spec.get('billingDuration') or spec.get('referenceQuantity'):continue
                row={**row,**spec,'name':str(row.get('name',''))+' '+str(spec.get('name',''))}
            if row.get('priceCurrency')!='EUR':continue
            if str(row.get('availability','')).lower().endswith(('soldout','discontinued','outofstock')):continue
            if re.search('reduced|réduit|child|enfant|student|membre|member|lidgeld|abonn|parking|boisson|supplement|supplément|donation|vip|pass annuel|étudiant|early bird',str(row.get('name','')),re.I):continue
            raw=str(row.get('price',''))
            if not raw:
                low=str(row.get('lowPrice',''))
                high=str(row.get('highPrice',''))
                if not re.fullmatch(AMOUNT,low):continue
                if high:
                    if not re.fullmatch(AMOUNT,high) or float(high.replace(',','.'))<float(low.replace(',','.')):continue
                    values.add(float(high.replace(',','.')))
                else:minimum=True
                raw=low
            if re.fullmatch(AMOUNT,raw):values.add(float(raw.replace(',','.')))
    if not values and not has_event and visible and key(' '.join(page.title))==key(title):
        text=' '.join(' '.join(page.visible).split())
        public=venue_quote(host,text)
        if public:return public
        if host in ('www.themusicvillage.com','www.forest-national.be') and not text_bounds(text):return None
        span=text_bounds(text)
        if span:return span
        price=admission(text)
        if price is not None:return dict(price=price)
    return bounds(values,minimum)

def fill(data,today,sites,fetch,previous,limit=6):
    hosts={'www.flagey.be','www.cirque-royal-bruxelles.be','www.themusicvillage.com'}|{urlsplit(v[0]).netloc for v in sites.values()}|{'www.visit.brussels','visit.brussels','www.abconcerts.be','www.bozar.be','www.forest-national.be','www.kvs.be','kanal.brussels','www.bronks.be','www.lavenerie.be','theatremarni.com','whalll.be'}
    cache={}
    for e in previous.get('events',[]):
        for s in e['sessions']:
            meta=s.get('fareSource')
            if meta and 0<=(today-meta['day'])<7:
                cache[e['id'],s['start'],s.get('time'),meta['url']]={k:s[k] for k in ('price','fareMin','fareMax','fareSource') if k in s}
    pending={}
    for e in data['events']:
        copy=' '.join(e.get(k,'') for k in ('description','full','directNote'))
        if not re.search(r'€|euros?\b|gratuit|libre|gratis|free admission',copy,re.I):copy=''
        rates=details(copy) if copy else {}
        span=text_bounds(copy) if copy else None
        rates.pop('Dès',None)
        if rates.get('Adultes') and not rates.get('Plein tarif') and not span and len(set(rates)-{'Adultes','Étudiants'})==0:
            span=dict(price=rates['Adultes'])
        if set(rates)=={'Prévente','Sur place'} and not span:
            span=bounds(list(rates.values()))
        if not rates:e.pop('rates',None)
        if rates:e['rates']=rates
        price=admission(copy) if copy else None
        if price is None and not re.search(r'par mois|abonnement|par an\b|saison|pack de|hors frais|à partir du|jusqu.au',copy,re.I):
            price=rates.get('Plein tarif')
        for s in e['sessions']:
            if known(e,s):continue
            if span:
                s.update(span,fareText=True)
                continue
            if price is not None:
                s['price']=price
                s['fareText']=True
                continue
            if not fetch:continue
            urls=[]
            if e.get('venue')=='The Music Village' and re.fullmatch(r'\d\d:\d\d',s.get('time','')) and s['time']!='00:00':
                urls.append(MUSIC+s['start']+'-'+s['time'].replace(':','-'))
            for field in ('page','agenda','tickets'):
                url=s.get(field,e.get(field,'')) or ''
                if field=='tickets' and 'visit.brussels' in url:continue
                parts=urlsplit(url)
                if s.get('cinemaFeed'):continue
                if parts.scheme=='https' and parts.netloc in hosts and parts.path.strip('/') and url not in urls:urls.append(url)
            for url in urls:
                hit=cache.get((e['id'],s['start'],s.get('time'),url))
                if hit:
                    s.update(hit)
                    break
            else:
                for i,url in enumerate(urls):pending.setdefault(url,[]).append((i,e,s))
    # Rotate through missing prices, preferring the organizer. Never retry a URL this run.
    count=0
    blocked=set()
    if fetch and limit>0 and any(e.get('venue')=='Flagey' and 'Cinéma' in e.get('categories',[]) for e in data['events']):
        count+=1
        try:
            page=Structured()
            page.feed(fetch(FLAGEY))
            flagey(data,' '.join(page.visible),today)
        except Exception:blocked.add('www.flagey.be')
    per_host={'www.flagey.be':count}
    import hashlib,datetime
    def order(url):
        i,e,s=pending[url][0]
        delta=datetime.date.fromisoformat(s['start']).toordinal()-today
        priority=0 if urlsplit(url).netloc in ('www.bozar.be','www.abconcerts.be','www.themusicvillage.com','www.forest-national.be','www.cirque-royal-bruxelles.be','www.flagey.be') else 1
        return (0 if today%3==0 else i), (0 if 0<=delta<14 else 1), (priority if today%3 else 0),hashlib.sha256((str(today)+url).encode()).digest()
    for url in sorted(pending,key=order):
        if count>=limit:break
        host=urlsplit(url).netloc
        if (limit>6 and per_host.get(host,0)>=4) or host in blocked or all(known(e,s) for _,e,s in pending[url]):continue
        count+=1
        per_host[host]=per_host.get(host,0)+1
        try:
            html=fetch(url)
            memo={}
            for _,e,s in pending[url]:
                if known(e,s):continue
                k=(e['id'],s['start'],s.get('time'))
                if k not in memo:
                    if len(memo)>=10:continue
                    single=len({(x['start'],x.get('time')) for x in e['sessions']})==1
                    memo[k]=quote(html,e['title'],s['start'],single or url.startswith(MUSIC),host,s.get('time'))
                value=memo[k]
                if value is not None:
                    s.update(value,fareSource=dict(url=url,day=today))
        except Exception:
            blocked.add(host)
