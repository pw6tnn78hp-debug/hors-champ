"""Optional Showtimes API v5 adapter. Never expose the server credential in a snapshot."""
import datetime as dt
import hashlib
import json
import re
import time
from urllib.parse import urlencode
from urllib.request import Request, build_opener
from zoneinfo import ZoneInfo
from catalogue import key,valid_url
from independent import LocalOnly,alias

BRUSSELS=ZoneInfo('Europe/Brussels')
POSTCODES={1000,1020,1030,1040,1050,1060,1070,1080,1081,1082,1083,1090,1120,1130,1140,1150,1160,1170,1180,1190,1200,1210}
LANG={'fra':'FR','nld':'NL','eng':'EN','deu':'DE','ita':'IT','spa':'ES','por':'PT','ara':'AR'}
def remote(token):
    opener=build_opener(LocalOnly())
    def get(resource,query):
        time.sleep(1.05)
        url='https://api.showtimes-api.com/v5/'+resource+'?'+urlencode(query)
        req=Request(url,headers={'Authorization':'Bearer '+token,'Accept':'application/json'})
        with opener.open(req,timeout=18) as res:return json.loads(res.read(4000000))
    return get

def venue(row):
    name=row['name']
    k=key((row.get('chain') or '')+' '+name)
    if 'ugc' in k and 'brouckere' in k:return 'UGC de Brouckère'
    if 'ugc' in k and 'toison' in k:return 'UGC Toison d’Or'
    if 'kinepolis' in k and ('brussel' in k or 'bruxelles' in k):return 'Kinepolis Bruxelles'
    return name

def region(row):
    if row.get('closed') or row.get('country')!='BE':return False
    if venue(row) in ('UGC de Brouckère','UGC Toison d’Or','Kinepolis Bruxelles'):return True
    return any(int(zipcode) in POSTCODES for zipcode in re.findall(r'\b1\d{3}\b',row.get('address') or ''))

def variant(show,film):
    audio=show.get('audio_languages') or []
    langs=[LANG.get(k,k.upper()) for k in audio]
    if film.get('original_language') in audio:langs.append('VO')
    subs=[LANG.get(k,k.upper()) for k in show.get('subtitle_languages') or []]
    label=' · '.join(filter(None,[' / '.join(langs),'ST '+' / '.join(subs) if subs else '']))
    return dict(audio=langs,subtitles=subs,version=label,tickets=valid_url(show.get('booking_link') or ''),
                soldout=show.get('sold_out') is True)

def collect(get,today,limit=22):
    calls=0
    def pages(resource,**query):
        nonlocal calls
        cursor=None
        seen=set()
        while True:
            if calls>=limit:raise RuntimeError('budget')
            calls+=1
            resp=get(resource,dict(country='BE',per_page=50,**query,**({'cursor':cursor} if cursor else {})))
            yield from resp['data']
            cursor=resp['meta']['next_cursor']
            if cursor is None:return
            if not cursor or cursor in seen:raise ValueError('cursor')
            seen.add(cursor)
    cinemas={c['id']:c for c in pages('cinemas',latitude=50.8467,longitude=4.3525,radius_km=13) if region(c)}
    if not cinemas:raise ValueError('cinemas')
    shows=[]
    ids=list(cinemas)
    partial=False
    for i in range(0,len(ids),50):
        group=','.join(map(str,ids[i:i+50]))
        films={f['id']:f for f in pages('films',cinema_id=group)}
        until=today+dt.timedelta(days=7)
        try:
            for show in pages('showtimes',cinema_id=group,**{'from':str(today),'to':str(until)}):
                c=cinemas.get(show['cinema_id'])
                moment=dt.datetime.fromisoformat(show['starts_at'].replace('Z','+00:00'))
                if moment.tzinfo:moment=moment.astimezone(BRUSSELS)
                if not c or not today<=moment.date()<until:continue
                for fid in show['film_ids']:
                    film=films.get(fid)
                    if not film or not film.get('title'):partial=True;continue
                    shows.append((c,film,show,moment))
        except RuntimeError as err:
            if str(err)!='budget':raise
            partial=True
            break
    return shows,dict(requests=calls,cinemas=len(ids),partial=partial)

def merge_shows(data,shows):
    index={}
    def names(title,place):return (key(title),alias(place))
    for e in data['events']:
        if 'Cinéma' in e['categories']:index.setdefault(names(e['title'],e['venue']),[]).append(e)
    added=0
    for cinema,film,show,moment in shows:
        room=venue(cinema)
        title=film['title']
        candidates=index.get(names(title,room)) or index.get(names(film.get('original_title') or title,room),[])
        if len(candidates)>1:continue
        page=valid_url(show.get('listing_page_link') or '') or valid_url(cinema.get('link') or '')
        if candidates:e=candidates[0]
        else:
            uid=hashlib.sha256(f"st:{cinema['id']}:{film['id']}".encode()).hexdigest()[:24]
            e=dict(id='hc-'+uid,title=title,venue=room,city='Ixelles' if room=='UGC Toison d’Or' else 'Bruxelles',categories=['Cinéma'],tags=['cinema'],
                   sessions=[],description='',address=cinema.get('address',''),price=None,page=page,url=page)
            data['events'].append(e)
            index[names(title,room)]=[e]
        start=str(moment.date())
        hour=moment.strftime('%H:%M')
        slot=next((x for x in e['sessions'] if x['start']==start==x.get('end',start) and x.get('time')==hour),None)
        if slot is None:
            slot=next((x for x in e['sessions'] if x['start']==start==x.get('end',start) and not x.get('time')),None)
            if slot is not None:slot['time']=hour
        if slot is None:
            slot=dict(start=start,time=hour,page=page,price=None)
            e['sessions'].append(slot)
            added+=1
        v=variant(show,film)
        options=slot.setdefault('variants',[])
        if v not in options:options.append(v)
        slot['version']=' / '.join(dict.fromkeys(x['version'] for x in options if x['version']))
        slot['soldout']=all(x['soldout'] for x in options)
        slot['tickets']=next((x['tickets'] for x in options if x['tickets'] and not x['soldout']),slot.get('tickets') or e.get('tickets',''))
        slot['cinemaFeed']=True
        end=show.get('ends_at')
        if end:
            finish=dt.datetime.fromisoformat(end.replace('Z','+00:00'))
            if finish.tzinfo:finish=finish.astimezone(BRUSSELS)
            slot['finish']=finish.strftime('%H:%M')
    for e in data['events']:
        if 'Cinéma' in e['categories']:e['sessions'].sort(key=lambda s:(s['start'],s.get('time','')))
    return added

def extend(data,today,token):
    from copy import deepcopy
    if not token:return
    try:
        shows,stats=collect(remote(token),today)
        copy=deepcopy(data)
        stats['added']=merge_shows(copy,shows)
        stats['byVenue']={}
        for event in copy['events']:
            n=sum(bool(s.get('cinemaFeed')) for s in event['sessions'])
            if n:
                room=event['venue']
                stats['byVenue'][room]=stats['byVenue'].get(room,0)+n
        data['events']=copy['events']
        data['sources']['showtimes']=stats
    except Exception as exc:
        data['sources']['showtimes']={'error':type(exc).__name__}
