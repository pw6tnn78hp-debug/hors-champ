from datetime import date
import unittest
from unittest.mock import patch
from independent import calendar, merge, enrich, SITES

day=date(2026,12,15)

class Calendars(unittest.TestCase):
    def test_calendar_dates(self):
        for venue,markup,expected in [
            ('Fuse','Fri 18 Dec <a href="/events/entry">Fuse presents: Test</a>','2026-12-18'),
            ('Recyclart','<a href="/fr/agenda/test">Club night 18.12.26</a>','2026-12-18'),
            ('Botanique','Vendredi 22 jan 2027 <a href="/fr/concert/test">Concert</a>','2027-01-22'),
            ('Xavier Hufkens','<a href="/artists/test">Artist</a> 4 March'+chr(8212)+'9 May 2027 Van Eyck','2027-03-04'),
            ('Cinéma Galeries','mardi 5 janvier Salle 1 <a href="https://tickets.test/brux">19:00 VO</a><a href="/fr/ida/">Ida</a>','2027-01-05')]:
            with self.subTest(venue=venue):
                rows=list(calendar(venue,markup,day))
                self.assertEqual(len(rows),1)
                self.assertEqual(rows[0]['start'],expected)
    def test_same_id_and_prices(self):
        event=dict(id='fixed',title='Film',venue='Cinéma Galeries',sessions=[dict(start='2027-01-05',time='19:00',soldout=True)])
        data=dict(events=[event])
        item=dict(venue='Cinéma Galeries',title='FILM !',page='https://galeries.be/fr/film',start='2027-01-05',time='19:00',price=9)
        merge(data,[item,item,dict(item,time='21:00')],day)
        self.assertEqual(len(data['events']),1)
        self.assertEqual(event['id'],'fixed')
        self.assertEqual(len(event['sessions']),2)
        self.assertTrue(event['sessions'][0]['soldout'])
        self.assertEqual(event['sessions'][0]['price'],9)
    def test_same_title_different_place(self):
        data={'events':[]}
        for venue in ['CINEMATEK','Cinéma Galeries']:
            item=dict(venue=venue,title='Film',page=SITES[venue][0],start='2027-01-05',time='19:00')
            merge(data,[item],day)
        self.assertEqual(len(data['events']),2)
    def test_offline_snapshot(self):
        data=enrich(dict(events=[]),day)
        n=len(data['events'])
        self.assertGreater(n,0)
        with patch('independent.fetch',side_effect=TimeoutError):
            enrich(data,day,live=True)
        self.assertEqual(len(data['events']),n)
        self.assertTrue(all(v=='TimeoutError' for v in data['sources']['direct']['calendars'].values()))
    def test_reject_external_links(self):
        self.assertEqual(list(calendar('Fuse','Fri 18 Dec <a href="https://other.invalid/events/">Fuse presents: test</a>',day)),[])
    def test_expired(self):
        self.assertEqual(enrich({'events':[]},date(2028,1,1))['events'],[])

class MultiplexTests(unittest.TestCase):
    def test_salle_et_seance(self):
        from independent import screenings
        import json
        event={'@type':'ScreeningEvent','name':'Film','location':{'name':'UGC De Brouckère'},'startDate':'2027-01-04T18:15:00Z'}
        page='<script type="application/ld+json">'+json.dumps({'@graph':[event,event,dict(event,startDate='2027-01-04'),dict(event,eventStatus='EventCancelled')]})+'</script>'
        items=list(screenings('UGC de Brouckère',page,day))
        self.assertEqual(len(items),1)
        self.assertEqual(items[0]['time'],'19:15')
        self.assertEqual(list(screenings('Kinepolis Bruxelles',page,day)),[])
        data={'events':[]}
        merge(data,items+items+[dict(items[0],title='Autre spectacle')],day)
        self.assertEqual(len(data['events']),2)
        self.assertEqual(len(data['events'][0]['sessions']),1)

    def test_selected_shows(self):
        from independent import selected_shows,ROOT
        shows=list(selected_shows(ROOT))
        self.assertEqual(len(shows),120)
        data={'events':[]}
        merge(data,shows+shows,day)
        self.assertEqual(len(data['events']),21)
        self.assertEqual(sum(len(e['sessions']) for e in data['events']),120)
        self.assertTrue(all(s['version'] and s['listing'].startswith('https://cinebel.dhnet.be/') for e in data['events'] for s in e['sessions']))
        after={'events':[]}
        merge(after,shows,date(2026,12,23))
        self.assertFalse(after['events'])
