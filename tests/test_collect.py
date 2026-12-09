import unittest
from collect import Structured, walk, normalize
class CollectorTest(unittest.TestCase):
    def test_event(self):
        p=Structured()
        p.feed('<script type="application/ld+json">{"@graph":[{"@type":"MusicEvent","name":"Test","startDate":"2027-01-01T20:00:00+01:00","url":"/event"}]}</script>')
        e=normalize(next(walk(p.objects)),dict(name="Test",venue="Test",category="Concerts",url="https://example.org/agenda"))
        self.assertEqual(e["start"],"2027-01-01")
        self.assertEqual(e["time"],"20:00")
        self.assertEqual(e["url"],"https://example.org/event")
        self.assertIsNone(e["price"])
    def test_cancelled(self):
        self.assertIsNone(normalize({"eventStatus":"https://schema.org/EventCancelled"},{}))
