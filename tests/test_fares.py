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
