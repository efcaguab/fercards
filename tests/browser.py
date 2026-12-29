"""Uses the app in a real browser, the way a person would. Needs playwright. Usage: python3 tests/browser.py [folder for screenshots]"""
import base64, glob, http.server, functools, json, os, sys, threading, unicodedata
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{server.server_port}/'

NOUNS = ['ten hrad castle', 'ta žába frog', 'to jezero lake', 'ten strom tree', 'ta kniha book', 'to okno window']
def words(n):
    out = []
    for i in range(n):
        a, cs, en = NOUNS[i % 6].split(' ')
        out.append(dict(id=f'w{i:03}', cs=f'{a} {cs}{i or ""}', en=f'{en}{i or ""}', note='', **{'from': 'mochi'}, added=0, changed=0, f=None, r=None))
    return dict(app='fercards', version=1, words=out)
def as_file(name, data): return dict(name=name, mimeType='application/json', buffer=json.dumps(data).encode())

class Remote:
    """Stands in for api.github.com."""
    def __init__(self): self.text, self.sha, self.puts, self.private = None, 0, 0, True
    def handle(self, route):
        r = route.request; path = r.url.split('/repos/')[1]
        def reply(code, body): route.fulfill(status=code, content_type='application/json', headers={'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*'}, body=json.dumps(body))
        if r.method == 'OPTIONS': return reply(200, {})
        if r.headers.get('authorization') != 'Bearer good': return reply(401, {})
        if not path.startswith('me/words'): return reply(404, {})
        if path == 'me/words/': return reply(200, dict(private=self.private))
        if r.method == 'PUT':
            body = json.loads(r.post_data)
            if self.text is not None and body.get('sha') != str(self.sha): return reply(409, {})
            self.text = body['content']; self.sha += 1; self.puts += 1; return reply(200, {})
        return reply(404, {}) if self.text is None else reply(200, dict(sha=str(self.sha), content=self.text))

with sync_playwright() as p:
    exe = os.environ.get('CHROME') or next(iter(glob.glob('/opt/pw-browsers/chromium-*/chrome-linux*/chrome')), None)
    browser = p.chromium.launch(executable_path=exe)
    errors = []
    def device(phone=True, **kw):
        c = browser.new_context(**(dict(viewport=dict(width=390, height=760), has_touch=True, is_mobile=True) if phone else dict(viewport=dict(width=1200, height=800))), reduced_motion='reduce', accept_downloads=True, **kw)
        page = c.new_page(); page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: errors.append(m.text) if 'Content Security' in m.text else None)
        return c, page
    def shot(page, name):
        if SHOTS: page.screenshot(path=f'{SHOTS}/{name}.png')
    def wait(page, expression):  # the page's security policy blocks playwright's own version
        for _ in range(100):
            if page.evaluate(expression): return
            page.wait_for_timeout(50)
        raise AssertionError('never happened: ' + expression)
    stored = lambda pg: {w['id']: w for w in pg.evaluate("import('./store.js').then(s => s.everything())")}
    done = lambda pg: {i + d: w[d] for i, w in stored(pg).items() for d in 'fr' if w.get(d) and w[d]['log']}

    def more(page):  # past the day's 20, after opening the app
        page.wait_for_selector('#next-round:visible'); assert 'Done for today' in page.inner_text('#between'); page.click('#next-round'); page.wait_for_selector('#card:visible')

    # ---- Phone ----
    ctx, pg = device(); pg.goto(URL)
    pg.wait_for_selector('#empty:visible'); shot(pg, '01-empty')
    pg.set_input_files('#file', as_file('w.json', words(60))); pg.wait_for_selector('#card:visible')
    assert '60 words added' in pg.inner_text('#toast')
    text = lambda s: pg.inner_text(s)
    # both directions show up in the first round
    kinds = set()
    shot(pg, '02-question')
    def current(): return (text('#direction'), text('#question'))
    first = current(); pg.tap('#question'); shot(pg, '03-answer')
    pg.tap('#forgot'); assert len(done(pg)) == 1 and current() != first
    # undo a wrong answer
    pg.tap('#undo'); assert current() == first and pg.is_visible('#knew') and not done(pg)
    pg.tap('#forgot'); seen = []
    assert text('#position') == '2 of 20'
    for i in range(19): seen.append(current()); kinds.add(text('#direction')); pg.tap('#show'); pg.tap('#forgot' if i == 9 else '#knew')
    assert first not in seen and current() == first and text('#position') == 'Missed: 2 left', 'forgotten cards return after all others'
    bar = lambda: pg.evaluate("[progress.value, progress.max, progress.style.getPropertyValue('--answered')]")
    assert bar() == [18, 20, '100%'], bar()  # 18 done, and red up to the end for the 2 missed
    shot(pg, '03-missed'); pg.tap('#show'); pg.tap('#forgot'); assert current() == seen[9]; pg.tap('#show'); pg.tap('#knew')
    assert current() == first and text('#position') == 'Missed: 1 left', 'and again, until recalled'
    assert 'Missed today' in text('#last')
    # several undos in a row
    pg.tap('#undo'); pg.tap('#undo'); assert current() == first; pg.tap('#forgot'); pg.tap('#show'); pg.tap('#knew'); assert current() == first
    # leave in the middle, look around, come back to the same card
    pg.tap('[data-tab=words]'); assert pg.is_visible('#rows') and not pg.is_visible('#card'); shot(pg, '04-words')
    pg.tap('[data-tab=history]'); shot(pg, '05-history'); assert '22' in text('#numbers')
    pg.tap('[data-tab=data]'); shot(pg, '06-data')
    pg.tap('[data-tab=review]'); assert current() == first
    # edit from inside the review
    pg.tap('#edit-card'); shot(pg, '07-edit'); assert 'Missed today' in text('#card-history')
    pg.fill('#en', 'changed'); pg.fill('#note', 'noted'); pg.tap('#form [type=submit]')
    pg.tap('#show'); assert 'changed' in text('#card') and 'noted' in text('#card')
    pg.tap('#knew')
    # add from any screen; the new word comes first in the next round
    pg.tap('nav [data-add]'); pg.fill('#cs', 'TEN HRAD'); assert 'Already' in text('#form-hint')
    pg.fill('#cs', '<b>nový'); pg.fill('#en', 'new'); pg.tap('#form [type=submit]'); assert 'Added' in text('#form-hint') and pg.input_value('#cs') == ''
    pg.tap('#cancel')
    for i in range(30):
        if not pg.is_visible('#show'): break
        kinds.add(text('#direction')); pg.tap('#show'); pg.tap('#knew')
    assert len(kinds) == 2 and 'Done for today' in text('#between') and 'missed 2 today' in text('#between'); shot(pg, '08-between')
    pg.tap('#undo-last'); assert pg.is_visible('#knew'); pg.tap('#knew')
    pg.tap('#next-round'); assert text('#question') in ('<b>nový', 'new')
    # words: search without accents, delete and bring back
    pg.tap('[data-tab=words]'); pg.fill('#search', 'zaba1'); assert 'žába1' in text('#rows')
    pg.fill('#search', 'novy'); pg.tap('#rows button'); pg.tap('#delete'); assert 'No word matches' in text('#words-count')
    pg.tap('#toast button'); assert '<b>nový' in text('#rows')
    pg.fill('#search', ''); pg.select_option('#sort', 'recent'); assert 'Last reviewed today' in pg.inner_text('#rows li >> nth=0')
    assert pg.evaluate('document.documentElement.scrollWidth') <= 390
    # everything works without a connection, also after closing the app
    pg.evaluate('navigator.serviceWorker.ready.then(() => 1)'); pg.reload(); wait(pg, 'Boolean(navigator.serviceWorker.controller)')
    more(pg); before = len(done(pg)); ctx.set_offline(True)
    pg.reload(); more(pg)
    assert pg.evaluate("document.fonts.load('17px Jost').then(f => f.length)") == 1
    pg.tap('#show'); pg.tap('#knew'); pg.tap('nav [data-add]'); pg.fill('#cs', 'offline'); pg.fill('#en', 'offline'); pg.tap('#form [type=submit]'); pg.wait_for_timeout(200); pg.reload(); more(pg)
    assert (len(done(pg)), any(w.get('cs') == 'offline' for w in stored(pg).values())) == (before + 1, True), (before, len(done(pg)), current()); ctx.set_offline(False)
    backup = pg.evaluate("import('./store.js').then(s => s.makeBackup())")

    # ---- Computer ----
    ctx2, pc = device(phone=False); pc.goto(URL); pc.wait_for_selector('#empty:visible')
    pc.set_input_files('#file', as_file('b.json', backup)); more(pc); assert done(pc) == done(pg)
    pc.set_input_files('#file', as_file('b.json', backup)); wait(pc, "document.querySelector('#toast').innerText.startsWith('0 words added, 0 updated')")
    shot(pc, '10-computer-question')
    n = len(done(pc)); q = pc.inner_text('#question')
    pc.click('[data-tab=words]'); pc.click('[data-tab=review]')   # the tab button keeps the focus
    pc.keyboard.press('ArrowRight'); assert len(done(pc)) == n, 'arrows do nothing before the answer shows'
    pc.keyboard.press(' '); assert pc.is_visible('#knew'); shot(pc, '11-computer-answer')
    pc.keyboard.press(' '); assert pc.is_visible('#knew') and pc.inner_text('#question') == q, 'space never grades'
    pc.keyboard.press('ArrowRight'); assert len(done(pc)) == n + 1
    pc.keyboard.press('Control+z'); assert pc.inner_text('#question') == q and len(done(pc)) == n
    pc.keyboard.press('ArrowLeft'); wait(pc, f"document.querySelector('#question').innerText !== {json.dumps(q)}")
    pc.click('[data-tab=data]')
    with pc.expect_download() as dl: pc.click('#export')
    assert json.load(open(dl.value.path()))['app'] == 'fercards'
    for bad in ({'x': 1}, {'app': 'fercards', 'words': [{'id': 'a'}]}):
        pc.set_input_files('#file', as_file('x.json', bad)); wait(pc, "/not a Fercards|damaged/.test(document.querySelector('#toast').innerText)")

    # ---- Mochi export with history ----
    ctx3, mo = device(); mo.goto(URL); mo.set_input_files('#file', ROOT + '/tests/sample.mochi'); mo.wait_for_selector('#card:visible')
    w = stored(mo); assert set(w) == {'aaaaaaa1', 'aaaaaaa2', 'aaaaaaa3'}, w
    a = w['aaaaaaa1']; assert (a['cs'], a['en']) == ('ten netopýr', 'bat') and [x[1] for x in a['f']['log']] == [0, 1, 1] and 's' not in a['f'] and a['f']['d'] > a['f']['log'][-1][0] and a['r']['log'][-1][1] == 0 and a['r']['again'], a
    assert (w['aaaaaaa2']['cs'], w['aaaaaaa2']['en'], w['aaaaaaa2']['note'], w['aaaaaaa2']['f']) == ('plavat, já plavu', 'to swim', 'imperfective', None)
    assert w['aaaaaaa3']['note'] == 'colloquial'; assert '2 cards skipped' in mo.inner_text('#toast')

    # ---- Sync between two devices ----
    remote = Remote()
    for c in (ctx, ctx2): c.route('https://api.github.com/**', remote.handle)
    def connect(page, repo, token):
        page.click('[data-tab=data]'); page.fill('#sync-repo', repo); page.fill('#sync-token', token); page.click('#sync-form button')
        wait(page, "!document.querySelector('#sync-status').hidden && document.querySelector('#sync-status').innerText !== 'Syncing…'"); return page.inner_text('#sync-status')
    assert 'token' in connect(pg, 'me/words', 'bad') and 'not found' in connect(pg, 'me/other', 'good')
    remote.private = False; assert 'public' in connect(pg, 'me/words', 'good') and remote.text is None; remote.private = True
    assert 'Connected' in connect(pg, 'https://github.com/me/words', 'good'); assert 'Connected' in connect(pc, 'me/words', 'good')
    now = lambda page: page.evaluate("import('./sync.js').then(s => s.sync())")
    now(pg); assert stored(pg) == stored(pc)
    # different changes on both, one deletion, one undo
    pg.evaluate("import('./store.js').then(async s => { await s.remove('w010'); await s.edit('w011', { cs: 'z telefonu', en: 'x', note: '' }); })")
    pc.evaluate("import('./store.js').then(s => s.setState('w011', 'r', { d: 20003, again: false, at: Date.now(), log: [[20000, 1]] }))")
    now(pg); now(pc); now(pg); a, b = stored(pg), stored(pc)
    assert a == b and a['w010'].get('deleted') and a['w011']['cs'] == 'z telefonu' and a['w011']['r']['log'] == [[20000, 1]]
    puts = remote.puts; now(pg); now(pc); assert remote.puts == puts, 'nothing new, nothing written'
    # a file written before FSRS: its answers come in, and its steps go
    file = json.loads(base64.b64decode(remote.text)); before_fsrs = next(w for w in file['words'] if w['id'] == 'w012')
    before_fsrs['f'] = dict(s=3, d=20827, again=False, at=4e12, log=[[20820, 1]])
    remote.text = base64.b64encode(json.dumps(file).encode()).decode(); remote.sha += 1
    now(pg); now(pc); f = stored(pg)['w012']['f']; assert 's' not in f and f['log'] == [[20820, 2]] and 20826 <= f['d'] <= 20830, f
    assert stored(pg) == stored(pc) and all('s' not in (w.get(d) or {}) for w in json.loads(base64.b64decode(remote.text))['words'] for d in 'fr')
    # undoing on one device reaches the other, and then nothing more is written
    before = done(pg); pg.tap('[data-tab=review]'); pg.tap('#show'); pg.tap('#forgot'); now(pg); now(pc); assert done(pc) != before
    pg.tap('#undo'); now(pg); now(pc); assert done(pc).keys() == before.keys(); puts = remote.puts; now(pg); now(pc); assert remote.puts == puts and stored(pg) == stored(pc)
    shot(pc, '12-computer-data')
    ctx2.unroute('https://api.github.com/**'); ctx2.route('https://api.github.com/**', lambda r: r.abort()); now(pc); assert 'No connection' in pc.inner_text('#sync-status')

    # ---- The day's 20, over reopening, two devices and midnight ----
    remote = Remote(); (ctx8, da), (ctx9, db) = device(), device()
    for c, page in ((ctx8, da), (ctx9, db)):
        c.route('https://api.github.com/**', remote.handle)
        page.clock.install(time='2027-01-10T21:00:00'); page.goto(URL)
    at = lambda page: page.inner_text('#position')
    def do(page, n, button='#knew'):
        for _ in range(n): page.tap('#show'); page.tap(button)
        page.wait_for_timeout(200)  # let the last answer reach the device's database
    def back(page):  # leave the app and return to it
        page.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); page.wait_for_timeout(300)
    da.set_input_files('#file', as_file('w.json', words(60))); da.wait_for_selector('#card:visible')
    connect(da, 'me/words', 'good'); connect(db, 'me/words', 'good')
    da.tap('[data-tab=review]'); db.tap('[data-tab=review]'); assert at(da) == at(db) == '1 of 20'
    do(da, 6); da.reload(); da.wait_for_selector('#card:visible'); assert at(da) == '7 of 20', at(da)
    do(da, 1, '#forgot'); da.reload(); da.wait_for_selector('#card:visible'); assert at(da) == '8 of 20', 'a forgotten card is counted once'
    # the other device was open all along, with its answer showing: it goes on from there
    now(da); db.tap('#show'); back(db); assert at(db) == '8 of 20' and db.is_visible('#show'), at(db)
    # news from the other device leaves a card that is still to do on the screen, with its answer
    db.tap('#show'); q = db.inner_text('#card')
    other = "import('./schedule.js').then(async r => { const s = await import('./store.js'), c = r.makeRound(s.words, r.today())[4]; await s.setState(c.id, c.dir, r.answer(s.get(c.id), c.dir, true, r.today())); })"
    da.evaluate(other); now(da); now(db); assert at(db) == '9 of 20' and db.inner_text('#card') == q and db.is_visible('#knew'), at(db)
    db.tap('#knew'); assert at(db) == '10 of 20'
    # and it leaves undo alone: the undone card is back, and what the other device did still counts
    da.evaluate(other); now(da); now(db); assert at(db) == '11 of 20' and db.is_enabled('#undo'), at(db)
    db.tap('#undo'); assert at(db) == '10 of 20' and db.inner_text('#card') == q and db.is_visible('#knew'), at(db)
    db.tap('#knew'); assert at(db) == '11 of 20'
    # the same for a card that was forgotten by mistake: it is not a missed one any more
    db.tap('#show'); q = db.inner_text('#card'); db.tap('#forgot'); assert at(db) == '12 of 20'
    da.evaluate(other); now(da); now(db); assert at(db) == '13 of 20', at(db)
    db.tap('#undo'); assert at(db) == '12 of 20' and db.inner_text('#card') == q and db.is_visible('#knew'), at(db)
    db.tap('#knew'); assert at(db) == '13 of 20'
    # closing the app with only missed cards left goes on with those
    while 'of 20' in at(db): do(db, 1)
    db.reload(); db.wait_for_selector('#card:visible'); assert at(db) == 'Missed: 1 left' and 'Missed today' in db.inner_text('#last'), at(db)
    for _ in range(30):
        if not db.is_visible('#show'): break
        do(db, 1)
    assert 'Done for today' in db.inner_text('#between') and 'You knew 19 and missed 1 today' in db.inner_text('#between') and len(done(db)) == 20, db.inner_text('#between')
    db.reload(); db.wait_for_selector('#between:visible'); assert 'Done for today' in db.inner_text('#between'); shot(db, '13-done')
    now(db); now(da); assert 'Done for today' in da.inner_text('#between') and stored(da) == stored(db)
    # another round only when asked for, and it doesn't come back by itself
    db.tap('#next-round'); assert at(db) == '21 of 40'; do(db, 2); assert at(db) == '23 of 40'; db.reload(); db.wait_for_selector('#between:visible')
    # the next day starts over, also when the app was never closed
    da.clock.set_system_time('2027-01-11T00:05:00'); back(da); assert da.is_visible('#card') and at(da) == '1 of 20', at(da)
    # an answer that was left showing is covered again the next day
    da.tap('#show'); da.clock.set_system_time('2027-01-12T08:00:00'); back(da); assert da.is_visible('#show') and at(da) == '1 of 20', at(da)
    # midnight in the middle of an extra round, with the app on the screen all the time
    db.tap('#next-round'); assert at(db) == '23 of 42'; db.tap('#show'); db.clock.set_system_time('2027-01-11T00:05:00'); db.tap('#knew'); db.wait_for_timeout(200); assert at(db) == '2 of 20', at(db)

    # ---- Voice, with a stand-in that writes down what it is asked to say ----
    ctx5, vo = device()
    STAND_IN = '''window.said = []; window.voices = []; window.last = null;
      window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
      Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => voices, addEventListener: (_, f) => { window.voicesArrive = f; }, cancel() { this.speaking = false; said.push('stop'); },
        speak(u) { if (window.iphone && !navigator.userActivation.hasBeenActive) return said.push('refused');
          if (!u.text) return said.push('empty'); this.speaking = true; last = u; u.onstart(); said.push([u.text, u.lang, u.voice?.voiceURI ?? null]); } } });'''
    vo.add_init_script(STAND_IN)
    said = lambda: vo.evaluate('said.splice(0)')
    talk = words(20)
    for w in talk['words']: w['cs'] += ' (nebo\ntak)...'
    vo.goto(URL); vo.set_input_files('#file', as_file('w.json', talk)); vo.wait_for_selector('#card:visible')
    czech = lambda: [vo.inner_text('#card .cs strong').replace(' (nebo\ntak)...', ', nebo, tak'), 'cs-CZ', None]
    directions = set(); assert said() == [], 'without a list of voices, nothing is read before the first tap'
    vo.tap('#position'); first = said()  # after it, an empty list still speaks
    for i in range(20):
        czech_first = 'Czech →' in vo.inner_text('#direction'); directions.add(czech_first)
        now_said = first if i == 0 else said()[1:]
        if i == 0 and not czech_first: assert now_said == ['empty'], 'the first tap lets an iPhone speak later'; now_said = []
        assert vo.locator('#card [data-speak]').count() == czech_first and now_said == ([czech()] if czech_first else []), 'the Czech is read when it shows, and not before'
        if czech_first:
            vo.tap('[data-speak]'); assert said() == ['stop', czech()] and vo.is_visible('#show'), 'hearing the question again does not show the answer'
        vo.tap('#show'); assert said() == ([] if czech_first else [czech()]), 'read only once'
        vo.tap('[data-tab=words]'); vo.tap('[data-tab=review]'); assert said() == ['stop'], 'not read again after a look around'
        vo.tap('[data-speak]'); said(); vo.tap('#knew')
        vo.wait_for_timeout(400)  # the voice waits for the sound
    assert len(directions) == 2 and said() == ['stop']; vo.tap('#undo-last'); assert said() == []
    vo.evaluate("voices.push({ lang: 'en-US', voiceURI: 'en' })"); vo.tap('[data-speak]')
    assert said() == [] and 'No working Czech voice' in vo.inner_text('#toast'), 'no Czech in an English voice'
    vo.evaluate("voices.push({ lang: 'cs-CZ', voiceURI: 'online', localService: false })"); vo.tap('[data-speak]'); assert said() == [], 'no online voices'
    vo.evaluate("voices.push({ lang: 'cs_CZ', voiceURI: 'plain', localService: true })"); vo.tap('[data-speak]'); assert said()[-1][2] == 'plain'
    vo.evaluate("voices.push({ lang: 'cs-CZ', voiceURI: 'com.apple.voice.enhanced.cs-CZ.Zuzana', localService: true })"); vo.tap('[data-speak]'); assert 'enhanced' in said()[-1][2]
    # leaving the card stops the voice, and a voice that fails says so, but not when it was only stopped
    for leave, back in (('[data-tab=words]', '[data-tab=review]'), ('#edit-card', '#cancel')):
        vo.tap('[data-speak]'); said(); vo.tap(leave); assert said() == ['stop'], leave
        vo.tap(back)
    hidden = lambda: vo.evaluate("document.querySelector('#toast').hidden")
    vo.evaluate("document.querySelector('#toast').hidden = true; last.onerror({ error: 'canceled' })"); assert hidden()
    vo.evaluate("last.onerror({ error: 'synthesis-failed' })"); assert not hidden()
    vo.tap('#knew'); vo.tap('#next-round'); vo.tap('#show'); vo.tap('#knew'); vo.tap('#show'); said(); vo.tap('[data-speak]'); said(); vo.tap('#undo'); assert said() == ['stop'], 'undo stops it, and stays silent'
    # a single forgotten card comes back at once and is read again; one that comes up behind the form is read when the form closes
    ctx6, one = device(); one.add_init_script(STAND_IN); one.goto(URL)
    one.tap('nav [data-add]'); one.evaluate('''Promise.all([import('./store.js'), import('./schedule.js')]).then(([s, { today }]) =>
      s.mergeIn([{ id: 'a', cs: 'ahoj', en: 'hi', note: '', from: 'me', added: 0, changed: 0, f: null, r: { at: 1, log: [[today() - 1, 1]] } }], 'user'))''')
    spoken = lambda: [s for s in one.evaluate('said') if isinstance(s, list)]
    assert spoken() == []; one.tap('#cancel'); wait(one, 'said.some(Array.isArray)'); assert spoken() == [['ahoj', 'cs-CZ', None]]
    one.reload(); one.wait_for_selector('#card:visible'); assert 'Czech →' in one.inner_text('#direction')
    # voices that load late: no guess without them, and read once when they are there
    assert spoken() == []; one.evaluate("voices.push({ lang: 'en-US', voiceURI: 'en', localService: true }); voicesArrive()"); assert spoken() == []
    one.evaluate("voices.push({ lang: 'cs-CZ', voiceURI: 'cs', localService: true }); voicesArrive(); speechSynthesis.speaking = false; voicesArrive()"); assert spoken() == [['ahoj', 'cs-CZ', 'cs']]
    # an iPhone refuses to speak before the first tap, so that tap reads the card, once
    one.add_init_script("window.iphone = true; window.voices.push({ lang: 'cs-CZ', voiceURI: 'cs', localService: true })")
    for first_tap, expected in (('#show', ['refused', ['ahoj', 'cs-CZ', 'cs']]), ('[data-speak]', ['refused', ['ahoj', 'cs-CZ', 'cs']]), ('[data-tab=words]', ['refused', 'empty'])):
        one.reload(); one.wait_for_selector('#card:visible'); one.tap(first_tap); assert one.evaluate('said') == expected, (first_tap, one.evaluate('said'))
    one.tap('[data-tab=review]')
    one.tap('#show'); one.tap('#forgot'); one.wait_for_selector('#show:visible'); assert one.evaluate('said')[2:] == [['ahoj', 'cs-CZ', 'cs']]
    for text, read in (('(na)psat', 'napsat'), ('přítel(kyně)', 'přítelkyně'), ('už (už ne)', 'už, už ne'), ('no...', 'no'), ('plavat, já plavu', 'plavat, já plavu')):
        assert vo.evaluate("t => import('./speech.js').then(s => s.spoken(t))", text) == read

    # ---- Sound: only for "Knew it", and the voice waits for it ----
    ctx7, so = device(); so.add_init_script(STAND_IN + '''window.notes = []; const start = OscillatorNode.prototype.start;
      OscillatorNode.prototype.start = function (at) { notes.push(this.frequency.value); window.audio = this.context; start.call(this, at); };
      window.tappedAt = 0; window.spokeAfter = null; addEventListener('click', () => { tappedAt = performance.now(); spokeAfter = null; }, true);
      const say = speechSynthesis.speak; speechSynthesis.speak = function (u) { if (u.text) spokeAfter ??= performance.now() - tappedAt; say.call(this, u); };''')
    so.goto(URL); so.set_input_files('#file', as_file('w.json', words(60))); so.wait_for_selector('#card:visible')
    def until_czech_next(button):  # answers cards until one is followed by a Czech question
        for _ in range(20):
            so.tap('#show'); so.evaluate('notes.length = 0'); so.tap(button)
            played = so.evaluate('notes.length')
            assert played == (6 if button == '#knew' else 0), (button, played)
            if 'Czech →' in so.inner_text('#direction'): return
        raise AssertionError('no Czech question')
    until_czech_next('#knew'); wait(so, 'spokeAfter !== null'); assert 335 <= so.evaluate('spokeAfter') < 600, so.evaluate('spokeAfter')
    until_czech_next('#forgot'); wait(so, 'spokeAfter !== null'); assert so.evaluate('spokeAfter') < 300, so.evaluate('spokeAfter')
    until_czech_next('#knew'); so.evaluate("said.length = 0; document.querySelector('[data-tab=words]').click()"); so.wait_for_timeout(500)
    assert not [s for s in so.evaluate('said') if isinstance(s, list)], 'leaving the card during the sound keeps the voice silent'
    # after the app was in the background, the sound is made anew
    fresh = lambda: (so.evaluate('window.old = window.audio; notes.length = 0'), so.tap('#show'), so.tap('#knew'), so.evaluate('notes.length === 6 && audio !== old'))[-1]
    so.tap('[data-tab=review]'); so.evaluate("Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden")
    wait(so, "audio.state === 'closed'"); assert fresh()
    # also after it was paused, so that no notes pile up; and while it runs, the same one is used
    wait(so, "audio.state === 'running'"); assert not fresh()
    so.evaluate('audio.suspend()'); wait(so, "audio.state === 'suspended'"); assert fresh(); wait(so, "old.state === 'closed'")
    # a sound that fails doesn't get in the way of the answer
    so.evaluate("audio.suspend(); window.AudioContext = class { constructor() { throw new Error('no sound'); } }; 0"); wait(so, "audio.state === 'suspended'")
    so.wait_for_timeout(200); n = len(done(so)); so.tap('#show'); so.tap('#knew'); so.wait_for_selector('#show:visible'); so.wait_for_timeout(200); assert len(done(so)) == n + 1

    # ---- Typing, English to Czech only ----
    def nouns():  # without the numbers of words(), and with Czech to English known until far in the future
        out = words(6)
        for w, noun in zip(out['words'], NOUNS): a, cs, w['en'] = noun.split(' '); w['cs'] = f'{a} {cs}'; w['f'] = dict(at=1, log=[[99999, 1]])
        return as_file('w.json', out)
    asked = lambda page: page.inner_text('#question')
    right = lambda page: next(n.split(' ')[1] for n in NOUNS if n.split(' ')[2] == asked(page))
    buttons = lambda page: page.evaluate("[...document.querySelectorAll('#round footer button')].slice(1).filter(b => !b.hidden).map(b => b.firstChild.data)")  # after Undo
    answers = lambda page: page.evaluate("import('./store.js').then(s => Object.fromEntries(s.everything().filter(w => w.r).map(w => [w.en, w.r.log.map(a => Math.min(a[1], 1))])))")  # 1 is known, 0 is not
    ctx10, ty = device(); ty.add_init_script(STAND_IN + 'window.notes = 0; const start = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function (at) { notes++; start.call(this, at); };')
    ty.goto(URL); ty.set_input_files('#file', nouns()); ty.wait_for_selector('#keys:visible'); shot(ty, '14-type')
    line = lambda: ty.inner_text('#typed')
    def press(text):  # "ž" is z and then ˇ, and so is the ring of "ů"
        for c in unicodedata.normalize('NFD', text): ty.tap('#keys [data-key="%s"]' % {'\u0301': '´', '\u030c': 'ˇ', '\u030a': 'ˇ'}.get(c, c))
    def slip(): word = right(ty); return word[:-1] + {'a': 'á', 'o': 'ó'}.get(word[-1], word[-1] + 'a')  # one letter wrong
    read = lambda: [s[0] for s in ty.evaluate('said') if isinstance(s, list)]
    # nothing typed: tapping the line does nothing, tapping the question shows the answer, and you judge
    q = asked(ty); ty.tap('#typed'); ty.evaluate("document.querySelector('#keys').click()"); assert buttons(ty) == ['Show answer'], 'a tap beside a key does nothing'; ty.tap('#question'); assert buttons(ty) == ['Forgot', 'Knew it'] and line() == ''
    ty.tap('#knew'); ty.tap('#undo'); assert asked(ty) == q and buttons(ty) == ['Forgot', 'Knew it']; ty.tap('#knew')
    # typed right: the letters survive a look around, the sound comes at once and then the voice, and the card leaves when that is over
    q = asked(ty); press(right(ty)); ty.tap('[data-tab=words]'); ty.tap('[data-tab=review]'); assert line() == right(ty) and buttons(ty) == ['Check']
    ty.tap('#question'); assert buttons(ty) == ['Check'], 'while something is typed, only the button checks it'
    ty.evaluate('said.length = notes = 0'); ty.tap('#show'); assert ty.evaluate('notes') == 6 and read() == [] and buttons(ty) == ['Next'] and ty.locator('#typed svg').count() == 1 and not ty.locator('mark').count(); shot(ty, '15-right')
    wait(ty, 'said.some(Array.isArray)'); ty.wait_for_timeout(400); assert asked(ty) == q, 'it stays while it is read'
    ty.evaluate('last.onend()'); wait(ty, f'question.innerText !== {json.dumps(q)}'); assert answers(ty)[q] == [1] and ty.evaluate('notes') == 6, 'no second sound'
    # undo goes back to the line with the letters; hearing it again stops the leaving
    ty.tap('#undo'); assert asked(ty) == q and line() == right(ty) and buttons(ty) == ['Check'] and not answers(ty).get(q)
    ty.tap('#show'); wait(ty, 'said.filter(Array.isArray).length === 2'); ty.tap('[data-speak]'); ty.evaluate('last.onend()'); ty.wait_for_timeout(400); assert asked(ty) == q
    # so does switching to another app
    ty.tap('#undo'); ty.tap('#show'); wait(ty, 'said.filter(Array.isArray).length === 4')
    ty.evaluate("Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden; last.onend()"); ty.wait_for_timeout(400); assert asked(ty) == q
    ty.tap('#show'); assert asked(ty) != q; ty.wait_for_timeout(350)
    # undo and then clear the line: the answer is read again when it shows
    ty.tap('#undo'); [ty.tap('#keys [data-key="⌫"]') for _ in line()]; ty.evaluate('said.length = 0'); ty.tap('#show'); wait(ty, 'said.some(Array.isArray)'); assert buttons(ty) == ['Forgot', 'Knew it']; ty.tap('#knew')
    # undo while a card is sliding away
    q = asked(ty); ty.tap('#show'); ty.evaluate("document.querySelector('#knew').click(); document.querySelector('#undo').click()"); wait(ty, f'question.innerText === {json.dumps(q)} && !document.querySelector("#knew").hidden'); assert not answers(ty).get(q); ty.tap('#knew')
    # one letter wrong: marked in both, silent, read at once, and it waits; a second tap that comes too soon does nothing
    first = asked(ty); wrong = slip(); press(wrong); ty.evaluate('said.length = notes = 0'); ty.tap('#show'); ty.tap('#show'); assert asked(ty) == first and line() == wrong and buttons(ty) == ['Next'] and ty.evaluate('notes') == 0 and len(read()) == 1
    assert ty.locator('#typed u').count() == 1 and ty.locator('#typed svg').count() == 0; shot(ty, '16-wrong'); ty.evaluate('last.onend()'); ty.wait_for_timeout(400); assert asked(ty) == first
    # undo before Next: nothing was counted
    ty.tap('#undo'); assert line() == wrong and buttons(ty) == ['Check'] and not answers(ty).get(first); ty.tap('#show'); ty.wait_for_timeout(350); ty.tap('#show'); assert answers(ty)[first] == [0]
    # another word that is right too: Edit adds it to the card, and the answer turns right
    q = asked(ty); press('zzz'); ty.tap('#show'); assert ty.inner_text('#typed s') == 'zzz' and not ty.locator('mark').count(); shot(ty, '17-other')
    ty.tap('#edit-card'); assert ty.inner_text('#accept') == 'Also accept “zzz”'; ty.tap('#accept'); shot(ty, '18-accept'); assert ty.input_value('#cs').endswith(', zzz'); ty.tap('#form [type=submit]'); wait(ty, "Boolean(document.querySelector('#typed svg'))")
    ty.wait_for_timeout(350); ty.tap('#show'); assert answers(ty)[q] == [1]
    # the missed one comes back at the end, and is typed again
    ty.wait_for_timeout(350)
    while 'Missed' not in ty.inner_text('#position'): ty.tap('#show'); ty.tap('#knew')
    assert asked(ty) == first and 'Missed today' in ty.inner_text('#last') and buttons(ty) == ['Show answer']; press(right(ty)); ty.tap('#show'); ty.wait_for_timeout(350); ty.tap('#show')
    assert 'You knew 5 and missed 1 today' in ty.inner_text('#between') and answers(ty)[first] == [0, 1]
    # on a computer the letters go straight to the card, ' and " are the accents, and Enter is the black button
    ctx11, tc = device(phone=False); tc.goto(URL); tc.set_input_files('#file', nouns()); tc.wait_for_selector('#keys:visible'); assert not tc.locator('#keys button:visible').count()
    q = asked(tc); tc.keyboard.type("z\"a' a"); assert tc.inner_text('#typed') == 'žá a'; shot(tc, '19-computer-type'); tc.keyboard.press('Enter'); assert buttons(tc) == ['Next']
    tc.keyboard.press('ArrowRight'); assert asked(tc) == q, 'the arrows are for judging yourself'; tc.keyboard.press('Control+z'); assert tc.inner_text('#typed') == 'žá a' and buttons(tc) == ['Check']
    tc.keyboard.press('Enter'); tc.wait_for_timeout(350); tc.keyboard.press('Enter'); assert asked(tc) != q and answers(tc)[q] == [0]
    tc.wait_for_timeout(350); q = asked(tc); tc.keyboard.press(' '); assert buttons(tc) == ['Forgot', 'Knew it']; tc.keyboard.press('Enter'); assert asked(tc) == q, 'Enter never judges'; tc.keyboard.press('ArrowRight'); assert answers(tc)[q] == [1]
    # after a click on another button, typing makes Enter the black button again
    q = asked(tc); tc.keyboard.type('ab'); tc.keyboard.press('Enter'); tc.click('#undo'); tc.keyboard.type('c'); tc.keyboard.press('Enter'); assert asked(tc) == q and buttons(tc) == ['Next'] and tc.inner_text('#typed') == 'abc'
    # a second click on Next that comes too soon does not show the next answer
    tc.wait_for_timeout(350); tc.click('#show'); tc.click('#show'); assert asked(tc) != q and buttons(tc) == ['Show answer']
    # deleting the word on the screen leaves the next card covered, with an empty line
    tc.keyboard.type('abc'); tc.keyboard.press('Enter'); tc.click('#edit-card'); tc.click('#delete'); assert buttons(tc) == ['Show answer'] and tc.inner_text('#typed') == 'How do you say it in Czech?'

    # ---- Small phone, dark ----
    ctx4, sm = device(color_scheme='dark'); sm.set_viewport_size(dict(width=360, height=560)); sm.goto(URL); sm.set_input_files('#file', as_file('b.json', backup)); more(sm); sm.wait_for_timeout(6200); sm.tap('#show'); shot(sm, '09-small-dark')
    assert sm.evaluate("document.querySelector('#knew').getBoundingClientRect().bottom <= document.querySelector('nav').getBoundingClientRect().top")
    assert not errors, errors
    print('ok')
