import unittest, datetime as dt
from agenda_import import normalize
class AgendaTest(unittest.TestCase):
    def test_sessions(self):
        x={'id':1,'translations':{'fr':{'name':'Film'}},'place':{'translations':{'fr':{'name':'Palace','address_zip':1000}}},'categories':{'main':{'translations':{'fr':'Cinéma'}}},'dates':[{'day':'2027-01-02','start':'19:00'},{'day':'2027-01-02','start':'21:00'},{'day':'2027-01-03','is_canceled':True}]}
        a=normalize(x,dt.date(2027,1,1),dt.date(2027,7,1))
        self.assertEqual(len(a),2)
        self.assertNotEqual(a[0]['id'],a[1]['id'])
        self.assertEqual(a[0]['categories'],['Cinéma'])
        x['is_canceled']=True
        self.assertEqual(normalize(x,dt.date(2027,1,1),dt.date(2027,7,1)),[])
