import unittest
from fares import admission, offers, fill
from unittest.mock import Mock
html='<script type="application/ld+json">{"@type":"MusicEvent","name":"Jazz","startDate":"2027-01-03","offers":{"priceCurrency":"EUR","price":"14.50"}}</script>'
class Fares(unittest.TestCase):
    def test_text(self):
        for text,price in [('Plein tarif : 12,50 €',12.5),('Tarifs : 19 € (plein) / 12 €',19),('Tickets €15',15),('Prix: 7€, 5€ (enfants)',7)]:
            self.assertEqual(admission(text),price)
        for text in ['Prix : 8 € par mois','8 €','Prix: 140€ + 2€/pers','Tarif 5 € à 10 €','Prix : 10€ pour les enfants','Tarif: 12€ Tarif: 22€']:
            self.assertIsNone(admission(text),text)
    def test_match(self):
        self.assertEqual(offers(html,'Jazz','2027-01-03'),14.5)
        self.assertIsNone(offers(html,'Jazz','2027-01-04'))
        self.assertIsNone(offers(html,'Rock','2027-01-03'))
    def test_limited_and_cached(self):
        def sample():
            return dict(events=[dict(id=str(n),title='Jazz',agenda='https://www.visit.brussels/fr/event/'+str(n),sessions=[dict(start='2027-01-03')]) for n in range(10)])
        f=Mock(return_value=html)
        a=sample()
        fill(a,100,{},f,{})
        self.assertEqual(f.call_count,6)
        b=sample()
        fill(b,101,{},f,a)
        self.assertEqual(f.call_count,10)
        self.assertTrue(all(e['sessions'][0]['price']==14.5 for e in b['events']))

class PriceSources(unittest.TestCase):
    def test_detail(self):
        page='<h1>Concert</h1><p>Étudiant € 30.4</p><p>Article 27 € 1.25</p><p>Tickets € 38</p>'
        self.assertEqual(offers(page,'Concert','2027-01-02',True),38)
        self.assertIsNone(offers(page,'Autre','2027-01-02',True))
        self.assertIsNone(offers(page,'Concert','2027-01-02'))
    def test_plein_tarif(self):
        self.assertEqual(admission('15€ plein tarif 10€ membres, étudiants'),15)
        self.assertEqual(admission('Prix : 19,00 € / 15,50 € tarif réduit'),19)
        self.assertIsNone(admission('Entrée gratuite pour les enfants'))
        self.assertEqual(admission('Entrée libre.'),0)

class Rates(unittest.TestCase):
    def test_types(self):
        from fares import details,api_amount
        self.assertEqual(details('Plein tarif 20 € ; réduit 9 €'),{'Plein tarif':20,'Réduit':9})
        self.assertIsNone(api_amount(dict(prices=[dict(type='standard',amount=8)])))
        self.assertEqual(api_amount(dict(prices=[dict(type='standard',amount=8,currency='EUR')])),8)

class MoreOffers(unittest.TestCase):
    def test_explicit(self):
        for text,price in [('Prix unique : 7 € pour le film et le goûter',7),('Avec un seul ticket (€10), vivez la soirée',10),('Entrée à 7 € en espèces',7),('Prix conseillé 10-15€',None),('Menu à 22 €',None)]:
            self.assertEqual(admission(text),price)
    def test_specification(self):
        page=html.replace('{"priceCurrency":"EUR","price":"14.50"}','{"priceSpecification":{"priceCurrency":"EUR","price":"14.50"}}')
        self.assertEqual(offers(page,'Jazz','2027-01-03'),14.5)
        self.assertIsNone(offers(page.replace('{"priceSpecification"','{"name":"student","priceSpecification"'),'Jazz','2027-01-03'))

class Published(unittest.TestCase):
    def test_bounds(self):
        from fare_sources import text_bounds
        self.assertEqual(text_bounds('Billets à partir de 48 €'),dict(price=None,fareMin=48))
        self.assertEqual(text_bounds('Prix : 28 € - 19,5 €'),dict(price=None,fareMin=19.5,fareMax=28))
        for bad in ['abonnement à partir de 15 €','Billets dès 10 € pour les enfants','Tarif 10 € + 5 €','tickets from €12 per month']:
            self.assertIsNone(text_bounds(bad))
    def test_structured(self):
        from fares import quote
        page=html.replace('"price":"14.50"','"lowPrice":12,"highPrice":24')
        self.assertEqual(quote(page,'Jazz','2027-01-03'),dict(price=None,fareMin=12,fareMax=24))
        self.assertIsNone(quote(page.replace('EUR','USD'),'Jazz','2027-01-03'))
        self.assertIsNone(quote(page,'Jazz','2027-01-04'))
    def test_venues(self):
        from fares import quote
        def get(host,body,title='Jazz'):
            return quote('<h1>Jazz</h1>'+body,title,'2027-01-01',True,'www.'+host)
        self.assertEqual(get('bozar.be','Student € 15 - 30 Standard € 30 - 48 - 64 - 80'),dict(price=None,fareMin=30,fareMax=80))
        self.assertEqual(get('abconcerts.be','Étudiant € 28 Tickets € 35'),dict(price=35))
        self.assertEqual(get('themusicvillage.com','Price members € 20 Price non-members € 22'),dict(price=22))
        self.assertIsNone(get('themusicvillage.com','Price non-members € 22','Other'))
        self.assertIsNone(get('forest-national.be','Parking 1 €/heure ou 3 € par soirée. Supplément de 2 euros.'))
    def test_calendar(self):
        from fare_sources import flagey
        import datetime
        e=dict(venue='Flagey',title='Film',categories=['Cinéma'],sessions=[dict(start='2026-12-17',time=t) for t in ['20:00','21:00']])
        flagey(dict(events=[e]),'Film jeu. 17 déc. Studio 5 cinéma € 7,00–€ 10,50 jeu. 17 déc. 21:00 tickets',datetime.date(2026,12,17).toordinal())
        self.assertNotIn('fareMin',e['sessions'][0])
        self.assertEqual(e['sessions'][1]['fareMax'],10.5)
    def test_translations(self):
        from fare_sources import translated_offer
        from agenda_import import plain
        x={'nl':{'longdescr':'x '*2000+'Basisprijs € 18'}}
        self.assertEqual(translated_offer(x,plain),dict(price=18))
        x['fr']={'shortdescr':'Tarif normal 20 €'}
        self.assertIsNone(translated_offer(x,plain))
    def test_cache(self):
        def sample():return dict(events=[dict(id='x',venue='A',title='Jazz',page='https://www.bozar.be/fr/test',sessions=[dict(start='2027-01-03',time='19:30')])])
        fetch=Mock(return_value='<h1>Jazz</h1>Standard € 8 - 30')
        a,b=sample(),sample()
        fill(a,100,{},fetch,{})
        fill(b,101,{},fetch,a)
        self.assertEqual(fetch.call_count,1)
        self.assertEqual(b['events'][0]['sessions'][0]['fareMax'],30)
