import datetime as dt
import unittest
from showtimes import collect,merge_shows,extend

class Cinema(unittest.TestCase):
    today=dt.date(2026,12,17)
    def get(self,resource,query):
        rows=dict(cinemas=[dict(id=1,country='BE',name='Brussels',chain='Kinepolis')],
                  films=[dict(id=2,title='Film',original_language='eng')],
                  showtimes=[dict(cinema_id=1,film_ids=[2],starts_at='2026-12-17T19:00:00Z',audio_languages=[lang]) for lang in ('eng','fra')])
        return dict(data=rows[resource],meta=dict(next_cursor=None))
    def test_merge(self):
        shows,stats=collect(self.get,self.today)
        data={'events':[]}
        self.assertEqual(merge_shows(data,shows),1)
        self.assertEqual(merge_shows(data,shows),0)
        s=data['events'][0]['sessions'][0]
        self.assertEqual(s['time'],'20:00')
        self.assertEqual(len(s['variants']),2)
    def test_limit(self):
        self.assertTrue(collect(self.get,self.today,2)[1]['partial'])
        data={}
        extend(data,self.today,None)
        self.assertEqual(data,{})

    def test_existing(self):
        shows,_=collect(self.get,self.today)
        e=dict(id='old',title='Film',venue='Kinepolis Brussels',categories=['Cinéma'],sessions=[dict(start='2026-12-17',time='',price=12)])
        data=dict(events=[e])
        merge_shows(data,shows)
        self.assertEqual(len(data['events']),1)
        self.assertEqual(len(e['sessions']),1)
        self.assertEqual(e['sessions'][0]['price'],12)
        self.assertEqual(e['sessions'][0]['time'],'20:00')
