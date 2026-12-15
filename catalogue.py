"""Offline, deterministic transformations shared by live imports and previous snapshots."""
import calendar
import datetime as dt
import hashlib
import json
import re
import unicodedata
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo


def horizon(day):
    y, m = divmod(day.year * 12 + day.month - 1 + 6, 12)
    return dt.date(y, m + 1, min(day.day, calendar.monthrange(y, m + 1)[1]))


def norm(s):
    return ''.join(c for c in unicodedata.normalize('NFKD', s.casefold())
                   if not unicodedata.combining(c)).replace('œ', 'oe')


def key(s):
    return ' '.join(re.findall(r'[^\W_]+', norm(s)))


def valid_url(url):
    try:
        p = urlsplit(url.strip())
        if p.scheme in ('http', 'https') and p.hostname and not p.username and not re.search(r'\s', url.strip()):
            return url.strip()
    except (ValueError, AttributeError):
        pass
    return ''


# Labels are matched individually. Composite genre lists are not evidence of
# a specific genre (e.g. "pop, rock, jazz…").
RULES = {
    'Cinéma': r'cinema|film|projection|cine club|court metrage|documentaires? et reportage',
    'Festivals': r'festivals?|filmfestival',
    'Art': r'expositions?|galeries? d art|photographie|arts? (?:contemporain|graphiques|plastiques)|peinture|sculpture|beeldende kunst',
    'Artisanat': r'artisanat|artisan|craft|ceramique|poterie|reliure|tissage|broderie|linogravure|serigraphie|keramiek|couture',
    'Scène': r'theatre|theater|danse|spectacles?|cirque|performance|humour|ballet|operas?|stand up|cabaret|comedie musicale',
    'Concerts': r'concerts?|musique|music|jazz|klassiek|operas?',
    'Nuit': r'clubbing|club night|techno|nightlife|soiree dansante|dj set|afterparty|rave|electro dj',
    'Culture': r'visites? guidees?|architecture|conferences?|litterature|patrimoine|design|bande dessinee',
}
DETAILS = {
    'architecture': r'architecture|architectuur|art nouveau|art deco',
    'design': r'design', 'photo': r'photographie|photography|fotografie',
    'exposition': r'expositions?|expo|tentoonstelling', 'vernissage': r'vernissage',
    'theatre': r'theatre|theater', 'danse': r'danse|ballet|dansvoorstelling',
    'opera': r'operas?', 'humour': r'humour|stand up|comedy',
    'documentaire': r'documentaires?|documentary', 'courtmetrage': r'court metrage|short films?',
    'cineclub': r'cine club|cineclub', 'animation': r'film d animation',
    'jazz': r'jazz', 'classique': r'musique classique|classique|classical',
    'rock': r'rock', 'indie': r'indie|independant', 'techno': r'techno',
    'electro': r'electro|electronic|electronique', 'house': r'house music|deep house',
    'clubbing': r'clubbing|dj set', 'ceramique': r'ceramique|keramiek|poterie',
    'atelier': r'ateliers?|workshop', 'litterature': r'litterature|lecture|poesie',
    'visite': r'visites? guidees?', 'conference': r'conferences?|rencontres?',
}
RULES = {k: re.compile(r'\b(?:' + v + r')\b') for k, v in RULES.items()}
DETAILS = {k: re.compile(r'\b(?:' + v + r')\b') for k, v in DETAILS.items()}


def classify(labels, title, description=''):
    labs = list(dict.fromkeys(key(x) for x in labels if x))
    if any(x in ('sport', 'activite sportive', 'manifestation sportive') for x in labs):
        return [], []
    practice = 'cours stages et ateliers' in labs or 'cours' in labs
    evidence = [x for x in labs if x not in ('cours stages et ateliers', 'pop rock jazz',
                                             'fitness gymnastique danse et sports de combats')]
    name = key(title)
    # A film title alone can describe another art form.
    if 'cinema' not in labs:
        evidence.append(name)
    elif re.search(r'\b(?:festival|filmfestival)\b', name):
        evidence.append('festival')
    s = ' | '.join(evidence)
    cats = [k for k, pat in RULES.items() if pat.search(s)]
    if practice:
        cats = [k for k in cats if k == 'Artisanat'] + ['Ateliers']
    if not cats:
        cats = ['Culture']
    tags = []
    if 'Nuit' in cats:
        s += ' | ' + ' '.join(re.findall(r'\b(?:techno|electro|indie|deep house)\b', key(description)))
    if 'Cinéma' in cats and re.search(r'\b(?:cinema independant|film independant|indie film)\b', key(description)):
        tags.append('cinemainde')
    if 'Festivals' in cats and 'Cinéma' in cats:
        tags.append('festivalcinema')
    if 'Nuit' in cats and re.search(r'\btechno\b', s):
        tags.append('soireetechno')
    tags.extend(k for k, pat in DETAILS.items() if pat.search(s))
    if 'classique' in tags and 'Concerts' not in cats:
        tags.remove('classique')
    tags.extend(norm(c) for c in cats)
    return cats, list(dict.fromkeys(tags))


def legacy_labels(e):
    labs = list(e['tags'])
    if labs and labs[-1] == norm(e['venue']):
        labs.pop()
    # Only remove generated categories. Preserve original 'cinema' and 'art'.
    return [t for t in labs if t not in ('artisanat', 'scene', 'culture', 'concerts', 'festivals', 'nuit')]


SESSION_FIELDS = ('page','agenda','tickets','homepage','finish')


def pack(rows, today, stamp):
    limit = horizon(today).isoformat()
    groups, excluded, beyond, duplicates = {}, 0, 0, 0
    for e in sorted(rows, key=lambda x: x['id']):
        if e['start'] > limit or e['end'] < today.isoformat():
            beyond += 1
            continue
        labs = e['labels'] if 'labels' in e else legacy_labels(e)
        cats, tags = classify(labs, e['title'], e['description'])
        if not cats:
            excluded += 1
            continue
        # Same-title entries with no venue, or different performers, stay separate.
        source = e['id'].rsplit('-', 4)[0]
        name = key(e['title']) or e['title']
        festival = 'Festivals' in cats
        if festival and name.endswith(' festival'):
            name = 'festival ' + name[:-9]
        identity = (name, key(e['venue']) or source, key(e['city']))
        performer = key(e['performers'])
        slot = (e['start'], e['end'], e['time'])
        group = groups.setdefault(identity, {})
        url = valid_url(e['url'])
        desc = e['description'].strip()
        # Multiple booking URLs for a generic title can represent different
        # productions. Require corroboration by description or link.
        signature = key(desc) if desc else url or source
        def agrees(v):
            other = key(v['performers'])
            if performer and other and performer != other:
                return False
            if source in v['sources'] or signature in v['signatures']:
                return True
            if url and url in v['links'] and (urlsplit(url).path.strip('/') or slot in v['slots']):
                return True
            return festival and 'Festivals' in v['categories'] and slot in v['slots']

        match = next((v for v in group.values() if agrees(v)), None)
        if not match:
            digest = hashlib.sha256(json.dumps([identity, source, performer]).encode()).hexdigest()[:24]
            match = group[digest] = dict(id='hc-'+digest, title=e['title'], venue=e['venue'],
                city=e['city'], performers=e['performers'], description=desc, categories=[],
                tags=[], slots={}, sources=set(), signatures=set(), links=set())
        if e.get('geo'):match.setdefault('geo',e['geo'])
        if e.get('image') and not match.get('image'):
            match.update(image=e['image'], credit=e.get('credit',''))
        for field in ('address','full'):
            if len(e.get(field,''))>len(match.get(field,'')):
                match[field]=e[field]
        match['sources'].add(source)
        match['signatures'].add(signature)
        match['links'].add(url)
        if len(desc) > len(match['description']):
            match['description'] = desc
        for field, values in [('categories', cats), ('tags', tags)]:
            match[field] = list(dict.fromkeys(match[field] + values))
        match['performers'] = match['performers'] or e['performers']
        slots = match['slots']
        if slot in slots:
            duplicates += 1
            old = slots[slot]
            old['soldout'] |= e['soldout']
            old['url'] = old['url'] or url
            for field in SESSION_FIELDS:
                old[field]=old[field] or e.get(field,'')
            if old['price'] != e['price']:
                old['price'] = None
        else:
            slots[slot] = dict(start=e['start'], end=e['end'], time=e['time'],
                               soldout=e['soldout'], price=e['price'], url=url,
                               **{f:e.get(f,'') for f in SESSION_FIELDS})
    events = []
    for group in groups.values():
        for v in group.values():
            slots = v.pop('slots')
            for field in ('sources', 'signatures', 'links'):
                del v[field]
            sessions = [slots[k] for k in sorted(slots)]
            for field in ('url', 'price', 'soldout', *SESSION_FIELDS):
                if field not in SESSION_FIELDS or sessions[0][field]:
                    v[field] = sessions[0][field]
                for s in sessions:
                    if s[field] == v.get(field,''):
                        del s[field]
            for s in sessions:
                if s['end'] == s['start']:
                    del s['end']
                if not s['time']:
                    del s['time']
            v['sessions'] = sessions
            events.append(v)
    if not events:
        raise ValueError('No valid cultural events. Snapshot unchanged.')
    events.sort(key=lambda e: (e['sessions'][0]['start'], e['id']))
    stats = dict(input=len(rows), outside=beyond, sport=excluded, duplicates=duplicates,
                 sessions=sum(len(e['sessions']) for e in events), count=len(events))
    return dict(schema=2, events=events, updated_at=stamp, through=limit,
                sources={'agenda.brussels': dict(ok=True, **stats)})


def write_snapshot(target, data):
    tmp = target.with_suffix('.tmp')
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf8')
    tmp.replace(target)
    print(data['sources'])


if __name__ == '__main__':
    import sys
    from pathlib import Path
    snapshot = json.loads(Path(sys.argv[1]).read_text())
    if snapshot.get('schema') == 2:
        raise SystemExit('Snapshot already packed')
    stamp = snapshot['updated_at']
    day = dt.datetime.fromisoformat(stamp).astimezone(ZoneInfo('Europe/Brussels')).date()
    write_snapshot(Path(sys.argv[2]), pack(snapshot['events'], day, stamp))
