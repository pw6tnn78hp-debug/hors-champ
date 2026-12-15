import datetime as dt
import unittest
from unittest.mock import patch
from pathlib import Path
from tempfile import TemporaryDirectory
import json

import agenda_import as api
from catalogue import classify, horizon, pack, valid_url


DAY = dt.date(2026, 12, 15)


def event(n=1, **fields):
    row = dict(id=f'agenda-{n}-2027-01-02-19:00', start='2027-01-02',
               end='2027-01-02', time='19:00', title='Festival Anima',
               labels=['Cinéma', 'Festival'], venue='Flagey', city='Ixelles',
               description='', performers='', price=None, soldout=False,
               url=f'https://example.org/{n}')
    return dict(row, **fields)


def catalogue(*rows):
    return pack(rows, DAY, '2026-12-15T00:00:00Z')['events']


class Catalogue(unittest.TestCase):
    def test_calendar(self):
        self.assertEqual(horizon(DAY), dt.date(2027, 6, 15))
        self.assertEqual(horizon(dt.date(2023, 8, 31)), dt.date(2024, 2, 29))
        self.assertEqual(horizon(dt.date(2026, 6, 30)), dt.date(2026, 12, 30))

    def test_dates(self):
        self.assertEqual(len(catalogue(event(),event(2, start='2027-06-16', end='2027-06-16'))),1)

    def test_duplicate(self):
        a,b = event(),event(2,title=' ANIMA Festival ',soldout=True)
        self.assertEqual(catalogue(a,b),catalogue(b,a))
        result, = catalogue(a,b)
        self.assertEqual(len(result['sessions']),1)
        self.assertTrue(result['soldout'])
        self.assertIn('festivalcinema',result['tags'])

    def test_separate(self):
        for fields in [dict(venue='Palace'),dict(city='Forest'),dict(venue='')]:
            self.assertEqual(len(catalogue(event(),event(2,**fields))),2)
        self.assertEqual(len(catalogue(event(performers='A'),event(2,performers='B'))),2)
        self.assertEqual(len(catalogue(event(labels=['Théâtre'],title='Soirée'),
                                       event(2,labels=['Théâtre'],title='Soirée'))),2)

    def test_packed_sessions(self):
        a=event(description='Même spectacle',price=0)
        b=event(2,description='Même spectacle',time='21:00',soldout=True)
        e,=catalogue(a,b)
        first,last=e['sessions']
        self.assertEqual(e['price'],0)
        self.assertIsNone(last['price'])
        self.assertEqual(last['url'],b['url'])
        self.assertEqual([first['time'],last['time']],['19:00','21:00'])
        self.assertTrue(last['soldout'])

    def test_precision(self):
        self.assertEqual(classify(['Sport','Fitness, gymnastique, danse et sports de combats'],'Danse'),([],[]))
        self.assertEqual(classify(['Cours, stages et ateliers','Théâtre'],'Impro')[0],['Ateliers'])
        self.assertIn('Artisanat',classify(['Atelier'],'Céramique')[0])
        self.assertNotIn('jazz',classify(['Concert','Pop, Rock, Jazz…'],'Groupe')[1])
        self.assertIn('soireetechno',classify(['Clubbing'],'Mix','Techno')[1])
        self.assertFalse(valid_url('javascript:alert(1)'))
        self.assertFalse(valid_url('https://[x'))

    def test_empty(self):
        with self.assertRaises(ValueError): catalogue()

    def test_live_shape(self):
        day=dt.datetime.now(api.ZoneInfo('Europe/Brussels')).date()
        x=dict(id=1,is_free='false',is_canceled='0',
               translations={'fr':{'name':'<b>Flûte</b> &amp; piano'}},
               place={'translations':{'fr':{'address_zip':'1000','name':'A'}}},
               categories={'main':{'translations':{'fr':'Concert'}}},
               dates=[{'day':str(day),'start':'20:30:00'},{'day':str(day),'start':'18:00','is_canceled':'1'}])
        def response(page):
            return {'response':{'page':page,'pageCount':2,'results':{'event':[x]}}}
        with TemporaryDirectory() as d, patch.object(api,'ROOT',Path(d)), \
             patch.object(api,'authenticate',return_value='mock'),patch.object(api.time,'sleep'):
            target=Path(d)/'events.json'
            with patch.object(api,'request',side_effect=[response(1),response(2)]) as req:
                api.main()
                self.assertEqual(req.call_count,2)
            saved=target.read_bytes()
            e,=json.loads(saved)['events']
            self.assertEqual(e['title'],'Flûte & piano')
            self.assertEqual(e['sessions'],[{'start':str(day),'time':'20:30'}])
            self.assertIsNone(e['price'])
            with patch.object(api,'request',side_effect=[response(1),response(1)]):
                with self.assertRaises(RuntimeError): api.main()
            self.assertEqual(saved,target.read_bytes())


class OfficialContent(unittest.TestCase):
    def test_links(self):
        x={'translations':{'fr':{'website':'https://example.org/fr/',
          'agenda_url':'https://visit.brussels/fr/visitors/agenda/event-detail.5700027653',
          'boxoffice_url':'https://tickets.example.org/123'}}}
        links=api.links(x,'Festival Anima')
        self.assertEqual(links['page'],'https://www.visit.brussels/fr/visiteurs/agenda/event-detail.Festival-Anima.5700027653')
        self.assertEqual(links['tickets'],'https://tickets.example.org/123')
        self.assertEqual(links['homepage'],'https://example.org/fr/')
        x['translations']['fr']['website']='https://example.org/fr/programme/anima'
        self.assertEqual(api.links(x,'Anima')['page'],x['translations']['fr']['website'])

    def test_media(self):
        media={'type':'Photo','link':'https://example.org/1.jpg','translations':{'fr':{'copyright':'© Test'}}}
        self.assertEqual(api.picture({'media':[{'type':'video','link':'https://example.org/play'},media]})['credit'],'© Test')
        self.assertEqual(api.picture({'media':dict(media,link='javascript:alert(1)')}),{})
        self.assertEqual(api.picture({'media':media})['image'],media['link'])

    def test_session_links(self):
        a,b=event(tickets='https://example.org/a',description='film'),event(2,time='22:00',description='film')
        e,=catalogue(a,b)
        self.assertEqual(e['tickets'],a['tickets'])
        self.assertEqual(e['sessions'][1]['tickets'],'')
