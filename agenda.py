"""Authenticated Agenda Brussels probe; never log tokens or raw payloads."""
import os, json, urllib.request, urllib.parse, urllib.error
from collections import Counter
TOKEN='https://api.brussels/api/token'
BASE='https://api.brussels/api/agenda/0.0.1'
def request(url, data=None, token=None):
    headers={'Accept':'application/json'}
    if data is not None: headers['Content-Type']='application/x-www-form-urlencoded'
    if token: headers['Authorization']='Bearer '+token
    try:
        with urllib.request.urlopen(urllib.request.Request(url,data=data,headers=headers),timeout=30) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        raise RuntimeError('HTTP '+str(e.code)+' at '+urllib.parse.urlsplit(url).path) from None
def authenticate():
    data=urllib.parse.urlencode(dict(grant_type='client_credentials',client_id=os.environ['AGENDA_CLIENT_ID'],client_secret=os.environ['AGENDA_CLIENT_SECRET'])).encode()
    return request(TOKEN,data=data)['access_token']
def shape(obj, depth=0):
    if depth>=9: return type(obj).__name__
    if isinstance(obj,dict): return {k:shape(v,depth+1) for k,v in obj.items()}
    if isinstance(obj,list): return {'count':len(obj),'first':shape(obj[0],depth+1) if obj else None}
    return type(obj).__name__
def main():
    token=authenticate()
    print('OAuth authentication successful')
    for path in ['/events','/events/categories','/lastUpdate']:
        try:
            payload=request(BASE+path,token=token)
            print(path,json.dumps(shape(payload),ensure_ascii=False))
            if path=='/events':
                response=payload['response']; print('Pagination',response['page'],response['pageCount'],response['resultCount'])
                for event in response['results']['event'][:2]: print('Event sample',json.dumps(event,ensure_ascii=False)[:12000])
        except Exception as e:
            print(path,type(e).__name__)
            if path=='/events': raise
if __name__=='__main__': main()
