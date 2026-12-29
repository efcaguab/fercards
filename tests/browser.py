"""Uses the app in a real browser, the way a person would. Needs playwright. Usage: python3 tests/browser.py [folder for screenshots]"""
import base64, glob, http.server, functools, json, os, sys, threading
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
        c = browser.new_context(**(dict(viewport=dict(width=390, height=760), has_touch=True, is_mobile=True) if phone else dict(viewport=dict(width=1200, height=800))), **(dict(reduced_motion='reduce', accept_downloads=True) | kw))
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

    def go(page, item):  # the menu on a phone, the tabs on a computer
        menu = page.locator('.menu:visible')
        if menu.count(): menu.tap()
        page.click('nav [data-add]' if item == 'add' else f'[data-tab={item}]')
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
    first = current(); pg.tap('#card'); shot(pg, '03-answer')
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
    assert 'Forgot today' in text('#last')
    # several undos in a row
    pg.tap('#undo'); pg.tap('#undo'); assert current() == first; pg.tap('#forgot'); pg.tap('#show'); pg.tap('#knew'); assert current() == first
    # leave in the middle, look around, come back to the same card
    pg.tap('#round .menu'); shot(pg, '03-menu'); assert text('#due-badge') and pg.is_visible('nav')
    pg.keyboard.press('z'); assert pg.is_visible('nav') and current() == first, 'keys leave the card alone while the menu is open'
    pg.keyboard.press('Escape'); assert not pg.is_visible('nav') and current() == first
    pg.tap('#round .menu'); pg.touchscreen.tap(350, 700); assert not pg.is_visible('nav') and pg.is_visible('#show'), 'a tap outside only closes the menu'
    pg.tap('#round .menu'); box = pg.locator('#round .menu').bounding_box(); pg.touchscreen.tap(box['x'] + 20, box['y'] + 20); assert not pg.is_visible('nav'), 'the button also closes it'
    pg.focus('#round .menu'); pg.keyboard.press('Enter'); assert pg.is_visible('nav'); pg.keyboard.press('Escape'); assert not pg.is_visible('nav')
    pg.tap('#round .menu'); pg.set_viewport_size(dict(width=844, height=390)); wait(pg, "!document.querySelector('#tabs').matches(':popover-open')"); assert pg.is_visible('nav')
    assert pg.evaluate("document.querySelector('nav').getBoundingClientRect().bottom <= document.querySelector('#round').getBoundingClientRect().top"), 'turning the phone closes the menu and shows the tabs'
    pg.set_viewport_size(dict(width=390, height=760))
    go(pg, 'words'); pg.tap('#words .menu'); box = pg.locator('#search').bounding_box(); pg.touchscreen.tap(box['x'] + 90, box['y'] + 20); assert not pg.is_visible('nav') and pg.evaluate("document.activeElement.id !== 'search'"), 'it does not reach the search box'
    pg.tap('#words .menu'); pg.tap('[data-tab=data]'); pg.evaluate("document.querySelector('#data').scrollTop = 9999"); assert pg.evaluate("document.querySelector('#data').scrollTop") > 0 and pg.locator('#data .menu').bounding_box()['y'] >= 0, 'the button stays while scrolling'
    go(pg, 'review'); assert current() == first
    go(pg, 'words'); assert not pg.is_visible('nav') and pg.is_visible('#rows') and not pg.is_visible('#card'); shot(pg, '04-words')
    go(pg, 'history'); shot(pg, '05-history'); assert '22' in text('#numbers')
    go(pg, 'data'); shot(pg, '06-data')
    go(pg, 'review'); assert current() == first
    # edit from inside the review
    pg.tap('#edit-card'); shot(pg, '07-edit'); assert 'Forgot today' in text('#card-history')
    pg.fill('#en', 'changed'); pg.fill('#note', 'noted'); pg.tap('#form [type=submit]')
    pg.tap('#show'); assert 'changed' in text('#card') and 'noted' in text('#card')
    pg.tap('#knew')
    # add from any screen; the new word comes first in the next round
    go(pg, 'add'); pg.fill('#cs', 'TEN HRAD'); assert 'Already' in text('#form-hint')
    pg.fill('#cs', '<b>nový'); pg.fill('#en', 'new'); pg.tap('#form [type=submit]'); assert 'Added' in text('#form-hint') and pg.input_value('#cs') == ''
    pg.tap('#cancel')
    for i in range(30):
        if not pg.is_visible('#show'): break
        kinds.add(text('#direction')); pg.tap('#show'); pg.tap('#knew')
    assert len(kinds) == 2 and 'Done for today' in text('#between') and 'forgot 2 today' in text('#between'); shot(pg, '08-between')
    pg.tap('#undo-last'); assert pg.is_visible('#knew'); pg.tap('#knew')
    pg.tap('#next-round'); assert text('#question') in ('<b>nový', 'new')
    # words: search without accents, delete and bring back
    go(pg, 'words'); pg.fill('#search', 'zaba1'); assert 'žába1' in text('#rows')
    pg.fill('#search', 'novy'); pg.tap('#rows button'); pg.tap('#delete'); assert 'No word matches' in text('#words-count')
    pg.tap('#toast button'); assert '<b>nový' in text('#rows')
    pg.fill('#search', ''); pg.select_option('#sort', 'recent'); assert 'Last reviewed today' in pg.inner_text('#rows li >> nth=0')
    assert pg.evaluate('document.documentElement.scrollWidth') <= 390
    # everything works without a connection, also after closing the app
    pg.evaluate('navigator.serviceWorker.ready.then(() => 1)'); pg.reload(); wait(pg, 'Boolean(navigator.serviceWorker.controller)')
    more(pg); before = len(done(pg)); ctx.set_offline(True)
    pg.reload(); more(pg)
    assert pg.evaluate("document.fonts.load('17px Jost').then(f => f.length)") == 1
    pg.tap('#show'); pg.tap('#knew'); go(pg, 'add'); pg.fill('#cs', 'offline'); pg.fill('#en', 'offline'); pg.tap('#form [type=submit]'); pg.wait_for_timeout(200); pg.reload(); more(pg)
    assert (len(done(pg)), any(w.get('cs') == 'offline' for w in stored(pg).values())) == (before + 1, True), (before, len(done(pg)), current()); ctx.set_offline(False)
    backup = pg.evaluate("import('./store.js').then(s => s.makeBackup())")

    # ---- Computer ----
    ctx2, pc = device(phone=False); pc.goto(URL); pc.wait_for_selector('#empty:visible')
    pc.set_input_files('#file', as_file('b.json', backup)); more(pc); assert done(pc) == done(pg)
    pc.set_input_files('#file', as_file('b.json', backup)); wait(pc, "document.querySelector('#toast').innerText.startsWith('0 words added, 0 updated')")
    shot(pc, '10-computer-question')
    n = len(done(pc)); q = pc.inner_text('#question')
    go(pc, 'words'); go(pc, 'review')   # the tab button keeps the focus
    pc.keyboard.press('ArrowRight'); assert len(done(pc)) == n, 'arrows do nothing before the answer shows'
    pc.keyboard.press(' '); assert pc.is_visible('#knew'); shot(pc, '11-computer-answer')
    pc.keyboard.press(' '); assert pc.is_visible('#knew') and pc.inner_text('#question') == q, 'space never grades'
    pc.keyboard.press('ArrowRight'); assert len(done(pc)) == n + 1
    pc.keyboard.press('z'); assert pc.inner_text('#question') == q and len(done(pc)) == n
    pc.keyboard.press('ArrowLeft'); wait(pc, f"document.querySelector('#question').innerText !== {json.dumps(q)}")
    go(pc, 'data')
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
        go(page, 'data'); page.fill('#sync-repo', repo); page.fill('#sync-token', token); page.click('#sync-form button')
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
    before = done(pg); go(pg, 'review'); pg.tap('#show'); pg.tap('#forgot'); now(pg); now(pc); assert done(pc) != before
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
    go(da, 'review'); go(db, 'review'); assert at(da) == at(db) == '1 of 20'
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
    db.reload(); db.wait_for_selector('#card:visible'); assert at(db) == 'Missed: 1 left' and 'Forgot today' in db.inner_text('#last'), at(db)
    for _ in range(30):
        if not db.is_visible('#show'): break
        do(db, 1)
    assert 'Done for today' in db.inner_text('#between') and 'You knew 19 and forgot 1 today' in db.inner_text('#between') and len(done(db)) == 20, db.inner_text('#between')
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
        go(vo, 'words'); go(vo, 'review'); assert said() == ['stop'], 'not read again after a look around'
        vo.tap('[data-speak]'); said(); vo.tap('#knew')
        vo.wait_for_timeout(400)  # the voice waits for the sound
    assert len(directions) == 2 and said() == ['stop']; vo.tap('#undo-last'); assert said() == []
    vo.evaluate("voices.push({ lang: 'en-US', voiceURI: 'en' })"); vo.tap('[data-speak]')
    assert said() == [] and 'No working Czech voice' in vo.inner_text('#toast'), 'no Czech in an English voice'
    vo.evaluate("voices.push({ lang: 'cs-CZ', voiceURI: 'online', localService: false })"); vo.tap('[data-speak]'); assert said() == [], 'no online voices'
    vo.evaluate("voices.push({ lang: 'cs_CZ', voiceURI: 'plain', localService: true })"); vo.tap('[data-speak]'); assert said()[-1][2] == 'plain'
    vo.evaluate("voices.push({ lang: 'cs-CZ', voiceURI: 'com.apple.voice.enhanced.cs-CZ.Zuzana', localService: true })"); vo.tap('[data-speak]'); assert 'enhanced' in said()[-1][2]
    # leaving the card stops the voice, and a voice that fails says so, but not when it was only stopped
    for leave, back in ((lambda: go(vo, 'words'), lambda: go(vo, 'review')), (lambda: vo.tap('#edit-card'), lambda: vo.tap('#cancel'))):
        vo.tap('[data-speak]'); said(); leave(); assert said() == ['stop']
        back()
    hidden = lambda: vo.evaluate("document.querySelector('#toast').hidden")
    vo.evaluate("document.querySelector('#toast').hidden = true; last.onerror({ error: 'canceled' })"); assert hidden()
    vo.evaluate("last.onerror({ error: 'synthesis-failed' })"); assert not hidden()
    vo.tap('#knew'); vo.tap('#next-round'); vo.tap('#show'); vo.tap('#knew'); vo.tap('#show'); said(); vo.tap('[data-speak]'); said(); vo.tap('#undo'); assert said() == ['stop'], 'undo stops it, and stays silent'
    # a single forgotten card comes back at once and is read again; one that comes up behind the form is read when the form closes
    ctx6, one = device(); one.add_init_script(STAND_IN); one.goto(URL)
    go(one, 'add'); one.evaluate('''Promise.all([import('./store.js'), import('./schedule.js')]).then(([s, { today }]) =>
      s.mergeIn([{ id: 'a', cs: 'ahoj', en: 'hi', note: '', from: 'me', added: 0, changed: 0, f: null, r: { at: 1, log: [[today() - 1, 1]] } }], 'user'))''')
    spoken = lambda: [s for s in one.evaluate('said') if isinstance(s, list)]
    assert spoken() == []; one.tap('#cancel'); wait(one, 'said.some(Array.isArray)'); assert spoken() == [['ahoj', 'cs-CZ', None]]
    one.reload(); one.wait_for_selector('#card:visible'); assert 'Czech →' in one.inner_text('#direction')
    # voices that load late: no guess without them, and read once when they are there
    assert spoken() == []; one.evaluate("voices.push({ lang: 'en-US', voiceURI: 'en', localService: true }); voicesArrive()"); assert spoken() == []
    one.evaluate("voices.push({ lang: 'cs-CZ', voiceURI: 'cs', localService: true }); voicesArrive(); speechSynthesis.speaking = false; voicesArrive()"); assert spoken() == [['ahoj', 'cs-CZ', 'cs']]
    # an iPhone refuses to speak before the first tap, so that tap reads the card, once
    one.add_init_script("window.iphone = true; window.voices.push({ lang: 'cs-CZ', voiceURI: 'cs', localService: true })")
    for first_tap, expected in (('#show', ['refused', ['ahoj', 'cs-CZ', 'cs']]), ('[data-speak]', ['refused', ['ahoj', 'cs-CZ', 'cs']]), ('#round .menu', ['refused', ['ahoj', 'cs-CZ', 'cs']])):
        one.reload(); one.wait_for_selector('#card:visible'); one.tap(first_tap); assert one.evaluate('said') == expected, (first_tap, one.evaluate('said'))
    one.keyboard.press('Escape')
    one.tap('#show'); one.tap('#forgot'); one.wait_for_selector('#show:visible'); assert one.evaluate('said')[2:] == ['stop', ['ahoj', 'cs-CZ', 'cs']]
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
    go(so, 'review'); so.evaluate("Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden")
    wait(so, "audio.state === 'closed'"); assert fresh()
    # also after it was paused, so that no notes pile up; and while it runs, the same one is used
    wait(so, "audio.state === 'running'"); assert not fresh()
    so.evaluate('audio.suspend()'); wait(so, "audio.state === 'suspended'"); assert fresh(); wait(so, "old.state === 'closed'")
    # a sound that fails doesn't get in the way of the answer
    so.evaluate("audio.suspend(); window.AudioContext = class { constructor() { throw new Error('no sound'); } }; 0"); wait(so, "audio.state === 'suspended'")
    so.wait_for_timeout(200); n = len(done(so)); so.tap('#show'); so.tap('#knew'); so.wait_for_selector('#show:visible'); so.wait_for_timeout(200); assert len(done(so)) == n + 1

    # ---- Swiping ----
    ctx8, sp = device(); sp.add_init_script(STAND_IN + "window.notes = []; const start = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function (at) { notes.push(this.context.state); start.call(this, at); };")
    sp.goto(URL); sp.set_input_files('#file', as_file('w.json', words(60))); sp.wait_for_selector('#card:visible')
    finger = ctx8.new_cdp_session(sp)
    def touch(kind, x=0, y=0): finger.send('Input.dispatchTouchEvent', dict(type=kind, touchPoints=[] if kind in ('touchEnd', 'touchCancel') else [dict(x=x, y=y)]))
    def drag(dx, dy=0, x=190, y=300, pause=30, end='touchEnd', steps=8):
        touch('touchStart', x, y)
        for i in range(1, steps + 1): touch('touchMove', x + dx * i / steps, y + dy * i / steps); sp.wait_for_timeout(pause)
        if end: touch(end)
        sp.wait_for_timeout(50)
    question, still = lambda: sp.inner_text('#question'), lambda: sp.evaluate("document.querySelector('#card').style.transform") == ''
    # before the answer shows: a short drag leaves it covered, a long one answers, and undo doesn't give the answer away
    q = question(); drag(50); assert question() == q and sp.is_visible('#show') and not done(sp) and still()
    for dx, known in ((150, True), (-150, False)):
        drag(dx); assert question() != q and [s['log'][-1][1] > 0 for s in done(sp).values()] == [known]
        sp.tap('#undo'); assert question() == q and sp.is_visible('#show') and 'covered' in sp.get_attribute('#reply', 'class') and not done(sp)
    # after it shows
    sp.evaluate('notes.length = 0'); sp.tap('#question'); assert sp.is_visible('#knew')
    for dx, dy, end in ((50, 0, 'touchEnd'), (-50, 0, 'touchEnd'), (20, 150, 'touchEnd'), (150, 0, 'touchCancel')):
        drag(dx, dy, end=end); assert question() == q and not done(sp) and still(), (dx, dy, end)
    drag(150, end=None); assert sp.evaluate("document.querySelector('#card').className") == 'to-right'; shot(sp, '12-swipe'); touch('touchEnd'); wait(sp, "!document.querySelector('#show').hidden")
    assert question() != q and still() and [s['log'][-1][1] > 0 for s in done(sp).values()] == [True] and sp.evaluate('notes.length') == 6
    assert set(sp.evaluate('notes')) == {'running'}, 'an earlier tap has made the sound ready'
    q = question(); sp.tap('#card'); sp.evaluate('notes.length = 0'); drag(-150); assert question() != q and len(done(sp)) == 2 and sp.evaluate('notes.length') == 0
    assert sorted(s['log'][-1][1] > 0 for s in done(sp).values()) == [False, True]
    sp.tap('#card'); assert sp.is_visible('#knew'), 'a tap right after a swipe counts'
    sp.tap('#undo'); assert question() == q and len(done(sp)) == 1
    drag(60, pause=1, steps=3); assert question() != q and len(done(sp)) == 2, 'a quick flick is enough'
    # from the speaker button, a swipe answers and doesn't speak
    while True:
        sp.tap('#card')
        if 'Czech →' in sp.inner_text('#direction'): break
        sp.tap('#knew')
    b = sp.evaluate("(r => [r.x + 24, r.y + 24])(document.querySelector('[data-speak]').getBoundingClientRect())")
    n = len(done(sp)); sp.wait_for_timeout(500); w = sp.inner_text('#question'); sp.evaluate('said.length = 0'); drag(-150, x=b[0], y=b[1]); assert len(done(sp)) == n + 1
    read = lambda: [s[0] for s in sp.evaluate('said') if isinstance(s, list)]
    assert w not in read()
    # the next Czech question is read after a swipe
    while 'Czech →' not in sp.inner_text('#direction'): sp.evaluate('said.length = 0'); drag(150)
    sp.wait_for_timeout(500); assert read() == [sp.inner_text('#question')], read()
    # undoing it, with its answer covered, doesn't read it again
    q = question(); drag(-150); sp.evaluate('speechSynthesis.cancel(); said.length = 0'); sp.tap('#undo'); sp.wait_for_timeout(400); assert question() == q and not read()
    # while the menu is open, a swipe doesn't reach the card; after it closes, one does
    n = len(done(sp)); sp.tap('#round .menu'); drag(150); assert question() == q and still() and len(done(sp)) == n
    if sp.is_visible('nav'): sp.touchscreen.tap(350, 700)
    assert not sp.is_visible('nav') and sp.is_visible('#show'); drag(150); assert question() != q and len(done(sp)) == n + 1; q = question()
    # out and exactly back, and switching apps halfway, leave nothing behind
    n = len(done(sp)); touch('touchStart', 190, 300)
    for x in (230, 260, 220, 190): touch('touchMove', x, 300)
    touch('touchEnd'); sp.wait_for_timeout(50); assert still() and len(done(sp)) == n
    drag(150, end=None); assert not still()
    sp.evaluate("Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden")
    assert still(); touch('touchEnd'); sp.wait_for_timeout(50); assert still() and question() == q and len(done(sp)) == n
    # with animations
    ctx9, sp = device(reduced_motion='no-preference'); sp.goto(URL); sp.set_input_files('#file', as_file('w.json', words(60))); sp.wait_for_selector('#card:visible')
    finger = ctx9.new_cdp_session(sp); sp.wait_for_timeout(300)
    q = question(); drag(50); assert sp.evaluate("document.querySelector('#card').getAnimations().length") == 1; sp.wait_for_timeout(250); assert still() and question() == q and not done(sp)
    drag(150); sp.wait_for_timeout(450); assert still() and question() != q and len(done(sp)) == 1
    # a mouse doesn't swipe
    pc.click('[data-tab=review]'); pc.wait_for_selector('#card:visible'); pc.click('#card'); n, q = len(done(pc)), pc.inner_text('#question')
    pc.mouse.move(600, 300); pc.mouse.down(); pc.mouse.move(800, 300, steps=5); pc.mouse.up(); assert len(done(pc)) == n and pc.inner_text('#question') == q

    # ---- Small phone, dark ----
    ctx4, sm = device(color_scheme='dark'); sm.set_viewport_size(dict(width=360, height=560)); sm.goto(URL); sm.set_input_files('#file', as_file('b.json', backup)); more(sm); sm.wait_for_timeout(6200); sm.tap('#show'); shot(sm, '09-small-dark')
    assert sm.evaluate("document.querySelector('#knew').getBoundingClientRect().bottom <= innerHeight - 16")
    assert not errors, errors
    print('ok')
