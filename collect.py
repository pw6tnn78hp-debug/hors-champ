"""Import JSON event feeds explicitly configured by the owner. No scraping by default."""
import json, urllib.request, pathlib, datetime
root=pathlib.Path(__file__).parent
sources=json.loads((root/'sources.json').read_text()); out={}; failures=[]
for source in sources:
    try:
        with urllib.request.urlopen(source['url'],timeout=25) as r: data=json.load(r)
        for e in data['events']:
            if not all(k in e for k in ('id','title','start','venue','categories','tags','url')): continue
            datetime.date.fromisoformat(e['start'])
            if e.get('end'): datetime.date.fromisoformat(e['end'])
            if not isinstance(e['tags'],list) or not isinstance(e['categories'],list): continue
            e['id']=source['name']+':'+str(e['id']); e['source']=source['name'];out[e['id']]=e
    except Exception as exc: failures.append(str(exc))
if failures: raise SystemExit('Import annulé : '+ '; '.join(failures))
if sources: (root/'events.json').write_text(json.dumps({'events':list(out.values())},ensure_ascii=False,indent=2))
else: print('Aucune source configurée ; programmation conservée.')
