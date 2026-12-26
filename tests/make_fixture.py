"""Writes tests/sample.mochi, a tiny Mochi export with made-up review history. Needs transit-python2."""
import io, json, os, zipfile, datetime
from transit.writer import Writer
from transit.transit_types import Keyword, TaggedValue
K = Keyword
def km(**k): return {K(a.replace('__q', '?').replace('_', '-')): v for a, v in k.items()}
D0 = datetime.datetime(2026, 1, 5, tzinfo=datetime.timezone.utc)
def rev(day, ok, interval):
    d = D0 + datetime.timedelta(days=day)
    return km(date=d, due=d + datetime.timedelta(days=interval), interval=interval, remembered__q=ok, duration=3.5)
cards = [
    km(id=K('aaaaaaa1'), deck_id=K('deck0001'), content='## ten netopýr\n\n<speech lang="cs-CZ">ten netopýr</speech>\n---\nbat', reviews=[rev(0, False, 1), rev(1, True, 2), rev(3, True, 48)], reverse_reviews=[rev(2, True, 1), rev(5, False, 1)], tags=frozenset(['x'])),
    km(id=K('aaaaaaa2'), deck_id=K('deck0001'), content='', name='plavat, já plavu', fields={K('name'): km(id=K('name'), value='plavat, já plavu'), K('backfld1'): km(id=K('backfld1'), value='to swim\n`imperfective`')}, reviews=[]),
    km(id=K('aaaaaaa3'), deck_id=K('deck0001'), content='## fajn _coll._\n---\nfine', reviews=[rev(4, True, 136)]),
    km(id=K('aaaaaaa4'), deck_id=K('deck0001'), content='old\n---\nold', archived__q=True),
    km(id=K('aaaaaaa5'), deck_id=K('deck0001'), content='just a note'),
]
buf = io.StringIO()
Writer(buf, 'json').write({K('version'): 2, K('decks'): [km(id=K('deck0001'), name='Czech', cards=cards)]})
with zipfile.ZipFile(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'sample.mochi'), 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('data.json', buf.getvalue()); z.writestr('sound.mp3', b'\0' * 100)
print(buf.getvalue()[:900])
