"""Enrich only the deployment copy, keeping the API response out of Git."""
import datetime as dt
import json
import os
from pathlib import Path
from catalogue import write_snapshot
from showtimes import BRUSSELS,extend

if __name__=='__main__':
    path=Path('events.json')
    data=json.loads(path.read_text())
    token=os.environ.pop('SHOWTIMES_API_TOKEN','').strip()
    if token:
        extend(data,dt.datetime.now(BRUSSELS).date(),token)
    else:
        data['sources']['showtimes']={'error':'missing'}
    write_snapshot(path,data)
