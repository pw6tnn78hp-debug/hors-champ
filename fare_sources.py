"""Admission evidence only. No venue defaults or inferred per-ticket averages."""
import datetime as dt
import re
from catalogue import key

NUM=r'(?<![\d.,])\d{1,3}(?:[.,]\d{1,2})?(?!\d|[.,]\d)'
EUR=rf'(?:€\s*{NUM}|{NUM}\s*€)'
FLAGEY='https://www.flagey.be/fr/agenda/cinema'
MUSIC='https://www.themusicvillage.com/en/concerts/'
def number(s):return float(s.replace(',','.'))

def bounds(values,minimum=False):
    if not values or min(values)<=0 or max(values)>999:return None
    if not minimum and len(set(values))==1:return dict(price=min(values))
    result=dict(price=None,fareMin=min(values))
    if not minimum:result['fareMax']=max(values)
    return result

def text_bounds(text):
    clean=' '.join(text.split())
    found=[]
    for m in re.finditer(rf'{EUR}(?:\s*(?:/|–|-|à)\s*{EUR})+',clean,re.I):
        before=clean[max(0,m.start()-60):m.start()]
        after=clean[m.end():m.end()+45]
        if not re.search(r'(?:prix|tarifs?|tickets?|billets?|entrée|places?|réservation|reservation@halles\.be)\s*(?:de|:)?\s*$',before,re.I) and not re.search(r'€(?:\s*/\s*'+NUM+r'\s*€){3,}',m[0]):continue
        if re.search(r'membre|enfant|étudiant|réduit|abonnement|par mois|cours|supplément|prévente|annuel|groupe|menu',before+' '+after,re.I):continue
        if re.match(r'\s*(?:\+|/|par |hors frais|pour les|[-–]\s*\d)',after,re.I):continue
        found.append(bounds([number(n) for n in re.findall(NUM,m[0])]))
    for m in re.finditer(rf'\b(?:billets?|tickets?|places?|entrée|tarifs?|prix|pwyc)\s*:?\s*(?:dès|à partir de|vanaf|from|starting at)\s*({EUR})',clean,re.I):
        if re.match(r'\s*(?:/|\+|par\b|per\b|pour\b|hors\b|[-–]|à\s*\d|réduit|enfant|étudiant|membre)',clean[m.end():],re.I):continue
        if re.search(r'(?:membre|abonnement|enfant|étudiant|réduit|menu|prévente)\W*$',clean[:m.start()],re.I):continue
        found.append(bounds([number(re.search(NUM,m[1])[0])],True))
    return found[0] if found and all(x==found[0] for x in found) else None

def venue_quote(host,text):
    labels={'www.bozar.be':r'Standard','www.abconcerts.be':r'Tickets',
            'www.themusicvillage.com':r'Price non-members',
            'www.flagey.be':r'Normal','www.forest-national.be':r'Prix des billets',
            'www.cirque-royal-bruxelles.be':r'Plein tarif'}
    if host not in labels:return
    pat=rf'\b{labels[host]}\s*:?\s*(€\s*{NUM}(?:\s*[-–]\s*€?\s*{NUM})*)'
    values=[]
    for m in re.finditer(pat,text,re.I):
        if re.match(r'\s*(?:/|\+|hors frais|par mois|pour les|réduit|à\s*\d)',text[m.end():],re.I):continue
        if re.search(r'(student|étudiant|membre|reduced|child|vip)\s*$',text[:m.start()],re.I):continue
        values.extend(number(x) for x in re.findall(NUM,m[1]))
    return bounds(values)

def flagey(data,visible,day):
    # Require title, weekday, date, time and a price within the same listing.
    text=' '.join(visible.split())
    weekday=r'(?:lun|mar|mer|jeu|ven|sam|dim)\.'
    headings=list(re.finditer(rf'{weekday} \d{{1,2}} \w+\.? [^€]{{0,35}}?Studio \d\b',text))
    for e in data['events']:
        if e['venue']!='Flagey' or 'Cinéma' not in e['categories']:continue
        title=key(e['title'])
        if len(title)<4:continue
        for i,h in enumerate(headings):
            if not re.search(r'(?:^| )'+re.escape(title)+r'$',key(text[:h.start()])):continue
            chunk=text[h.end():headings[i+1].start() if i+1<len(headings) else len(text)]
            price=re.match(rf'[^€]{{0,115}}€\s*({NUM})\s*[–-]\s*€\s*({NUM})',chunk)
            if not price:continue
            q=bounds([number(price[1]),number(price[2])])
            if not q:continue
            for s in e['sessions']:
                if known(e,s) or not s.get('time'):continue
                date=dt.date.fromisoformat(s['start'])
                if not 0<=date.toordinal()-day<45:continue
                wd='lun mar mer jeu ven sam dim'.split()[date.weekday()]
                month='janv févr mars avr mai juin juil août sept oct nov déc'.split()[date.month-1]
                if re.search(rf"\b{wd}\. 0?{date.day} {month}\.? {re.escape(s['time'])}\b",chunk):
                    s.update(q,fareSource=dict(url=FLAGEY,day=day))

def known(e,s):
    return s.get('price',e.get('price')) is not None or s.get('fareMin') is not None

def translated_offer(translations,plain):
    """Use published, labelled public prices before the description is shortened."""
    found=[]
    for language in ('fr','nl','en'):
        fields=translations.get(language)
        if not isinstance(fields,dict):continue
        for field in ('shortdescr','longdescr'):
            raw=fields.get(field)
            if not isinstance(raw,str) or '€' not in raw:continue
            text=plain(raw)
            span=text_bounds(text)
            if span:found.append(span)
            for m in re.finditer(rf'\b(?:plein tarif|tarif normal|standard ticket price|regular admission|normale toegangsprijs|standaardprijs|basisprijs)\s*:?\s*({EUR})',text,re.I):
                if re.match(r'\s*(?:/|[-–+]|par |per |pour |hors |for |voor |à\s*\d|€|\d|to\b|tot\b)',text[m.end():],re.I):continue
                if re.search(r'(?:abonnement|cours|student|membership|parking|menu|enfant|supplement)\b',text[max(0,m.start()-38):m.start()],re.I):continue
                found.append(bounds([number(re.search(NUM,m[1])[0])]))
    return found[0] if found and all(x==found[0] for x in found) else None

def apply_translations(data,offers):
    for e in data['events']:
        for s in e['sessions']:
            url=s.get('agenda',e.get('agenda'))
            if url and offers.get(url) and not known(e,s):
                s.update(offers[url],fareText=True)
