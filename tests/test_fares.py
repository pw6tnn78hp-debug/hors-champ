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
