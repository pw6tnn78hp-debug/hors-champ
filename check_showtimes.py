"""Small integration check. Report counters only, never HTTP bodies or credentials."""
import os
import datetime as dt
from urllib.error import HTTPError
from showtimes import BRUSSELS,collect,merge_shows,remote,venue,region

def check():
    token=os.environ.pop('SHOWTIMES_API_TOKEN','').strip()
    if not token:raise SystemExit('HC_CHECK missing secret')
    get=remote(token)
    targets=['UGC de Brouckère','UGC Toison d’Or','Kinepolis Bruxelles']
    def fetch(resource,query):
        try:
            response=get(resource,query)
        except HTTPError as err:
            raise SystemExit(f'HC_CHECK {resource} HTTP {err.code}') from None
        rows=response['data']
        print('HC_CHECK',resource,len(rows))
        if resource=='cinemas':
            rows=[r for r in rows if region(r) and venue(r) in targets]
            print('HC_CHECK target cinemas',len(rows))
            response['data']=rows
        return response
    today=dt.datetime.now(BRUSSELS).date()
    shows,stats=collect(fetch,today,limit=9)
    data={'events':[]}
    added=merge_shows(data,shows)
    print('HC_CHECK',today,stats,'sessions',added)
    for name in targets:
        films=[e for e in data['events'] if e['venue']==name]
        slots=[s for e in films for s in e['sessions']]
        print('HC_CHECK',name,'films',len(films),'sessions',len(slots),'versions',sum(bool(s['version']) for s in slots))
    if not added:raise SystemExit('HC_CHECK no sessions')
    if merge_shows(data,shows):raise SystemExit('HC_CHECK duplicate sessions')

if __name__=='__main__':
    try:check()
    except Exception as err:
        import traceback
        frame=traceback.extract_tb(err.__traceback__)[-1]
        raise SystemExit(f'HC_CHECK {type(err).__name__} {os.path.basename(frame.filename)} line {frame.lineno}') from None
