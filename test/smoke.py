"""UI smoke test: serves the interface with a fake recorder client and drives it in Chrome.
Run:  python3 test/smoke.py   (needs playwright and a Chrome at /usr/bin/google-chrome)"""
import http.server, threading, os, sys, json, functools
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

class H(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        p = path.split('?')[0]
        if p == '/api/client.js':
            return os.path.join(ROOT, 'test', 'fake-client.js')
        return super().translate_path(path)
    def log_message(self, *a): pass

srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory=os.path.join(ROOT, 'interface')))
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{srv.server_address[1]}/index.html'

fails = []
def check(name, cond, extra=''):
    print(('ok   ' if cond else 'FAIL ') + name + (f'  [{extra}]' if extra and not cond else ''))
    if not cond: fails.append(name)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1100, 'height': 700})
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
    pg.goto(BASE); pg.wait_for_selector('#tg-table tbody tr[data-n]')

    check('system select lists both systems', pg.eval_on_selector_all('#system option', 'o=>o.map(x=>x.value)') == ['other', 'pueblo'])
    check('defaults to the system that has talkgroups', pg.input_value('#system') == 'pueblo')
    check('three talkgroup rows', pg.locator('#tg-table tbody tr[data-n]').count() == 3)
    check('connection chip shows control', 'control' in pg.inner_text('#conn'))
    check('no banner with control access', pg.locator('#banner').is_hidden())

    # edit a name and a flag, then apply
    pg.fill('tr[data-n="101"] input[data-f=alphaTag]', 'PD Dispatch')
    pg.check('tr[data-n="102"] input[data-f=ignore]')
    check('dirty bar counts two changes', '2 unsaved' in pg.inner_text('#dirty-text'))
    pg.fill('tr[data-n="101"] input[data-f=alphaTag]', 'PD Disp')  # back to original
    check('reverting a cell un-stages it', '1 unsaved' in pg.inner_text('#dirty-text'))
    pg.click('#dirty-apply')
    calls = pg.evaluate('window.__calls')
    check('setTalkgroup sent only the changed cell', calls == [['setTalkgroup', 'pueblo', 102, {'ignore': True}]], json.dumps(calls))
    check('dirty bar hidden after apply', pg.locator('#dirty').is_hidden())

    # filter + sort
    pg.fill('#tg-filter', 'fire')
    check('filter narrows rows', pg.locator('#tg-table tbody tr[data-n]').count() == 1)
    pg.fill('#tg-filter', '')

    # unknown talkgroups
    pg.evaluate("window.__rec.emit('monitorEvent',{kind:'tgFirstSeen',system:'pueblo',talkgroup:301,alphaTag:'EMS 1'})")
    pg.evaluate("window.__rec.emit('monitorEvent',{kind:'tgFirstSeen',system:'pueblo',talkgroup:301,alphaTag:'EMS 1'})")
    pg.evaluate("window.__rec.emit('monitorEvent',{kind:'tgFirstSeen',system:'pueblo',talkgroup:101,alphaTag:'dup'})")
    pg.click('button[data-tab=unknown]')
    check('unknown list de-duplicates and skips known', pg.locator('#unk-table tbody tr[data-i]').count() == 1)
    pg.check('#unk-table tr[data-i="0"] input[data-f=picked]')
    pg.fill('#unk-table tr[data-i="0"] input[data-f=name]', 'EMS Dispatch')
    pg.evaluate('window.__calls.length = 0')
    pg.click('#unk-add')
    c = pg.evaluate('window.__calls')
    check('setTalkgroups appends the new row to the existing three',
          len(c) == 1 and c[0][0] == 'setTalkgroups' and len(c[0][2]) == 4 and c[0][2][3]['number'] == 301 and c[0][2][3]['alphaTag'] == 'EMS Dispatch', json.dumps(c)[:300])

    # import preview + merge
    pg.click('button[data-tab=import]')
    pg.fill('#csv-text', 'Decimal,Alpha Tag,Description\n101,PD Disp,Police dispatch\n102,PD Tactical,Police tactical\n999,New TG,Brand new\n')
    pg.click('#csv-preview')
    s = pg.inner_text('#csv-result .diff-sum')
    check('diff summary: 1 new, 1 changed, 1 identical, 1 missing', '1 new' in s and '1 changed' in s and '1 identical' in s and '1 in the recorder' in s, s)
    pg.evaluate('window.__calls.length = 0')
    pg.click('#csv-merge')
    c = pg.evaluate('window.__calls')
    nums = [r['number'] for r in c[0][2]] if c else []
    check('merge keeps untouched talkgroup 201 and adds 999', nums == [101, 102, 201, 999], str(nums))
    check('merge left TG 102 mode alone', c and [r for r in c[0][2] if r['number'] == 102][0]['mode'] == 'DE')

    # units
    pg.click('button[data-tab=units]')
    check('units list shows named + heard radios', pg.locator('#un-table tbody tr[data-u]').count() == 2)
    pg.fill('#un-table tr[data-u="5000"] input[data-f=name]', 'Medic Five')
    pg.fill('#un-new-id', '0x1C14'); pg.fill('#un-new-name', 'Deputy'); pg.click('#un-add')
    pg.evaluate('window.__calls.length = 0')
    pg.click('#dirty-apply')
    c = sorted(pg.evaluate('window.__calls'))
    check('unit names sent, hex normalized to decimal', c == [['setUnitName', 'pueblo', '5000', 'Medic Five'], ['setUnitName', 'pueblo', '7188', 'Deputy']], json.dumps(c))

    pg.click('button[data-tab=talkgroups]')
    pg.screenshot(path=os.path.join(ROOT, 'test', 'screenshot.png'))

    # listen-only mode
    pg2 = b.new_page(viewport={'width': 390, 'height': 700})
    pg2.goto(BASE + '?access=listen'); pg2.wait_for_selector('#tg-table tbody tr[data-n]')
    check('listen access: banner shown', pg2.locator('#banner').is_visible())
    check('listen access: inputs disabled', pg2.locator('#tg-table input[data-f=alphaTag]').first.is_disabled())
    pg2.screenshot(path=os.path.join(ROOT, 'test', 'screenshot-phone.png'))
    # recorder refuses the socket (sign-in required): after a wait, a sign-in link appears, not an empty page
    pg3 = b.new_page(viewport={'width': 900, 'height': 600})
    pg3.goto(BASE + '?connected=0')
    check('before the wait the chip says connecting', 'connecting' in pg3.inner_text('#conn'))
    pg3.wait_for_selector('#banner a[href="/signin"]', timeout=8000)
    check('not connected: sign-in link shown', pg3.locator('#banner a[href="/signin"]').is_visible())
    check('not connected: chip says disconnected', 'disconnected' in pg3.inner_text('#conn'))
    pg3.screenshot(path=os.path.join(ROOT, 'test', 'screenshot-signin.png'))
    # regression: a busy recorder (messages every 50 ms) must not rebuild the table under the user's mouse
    pg4 = b.new_page(viewport={'width': 1100, 'height': 700})
    pg4.goto(BASE); pg4.wait_for_selector('#tg-table tbody tr[data-n]')
    pg4.evaluate("""() => { window.__rebuilds = 0;
      new MutationObserver(m => { window.__rebuilds++; }).observe(document.querySelector('#tg-table'), {childList: true, subtree: true});
      const c = window.__client || null; }""")
    pg4.evaluate("""() => { const t = setInterval(() => window.__tick && window.__tick(), 50); window.__t = t; }""")
    pg4.wait_for_timeout(1500)
    check('idle recorder chatter does not rebuild the table', pg4.evaluate('window.__rebuilds') == 0, str(pg4.evaluate('window.__rebuilds')))
    box = pg4.locator('tr[data-n="101"] input[data-f=alphaTag]').bounding_box()
    pg4.mouse.move(box['x'] + 10, box['y'] + 8); pg4.mouse.down(); pg4.wait_for_timeout(300); pg4.mouse.up()
    pg4.keyboard.type('XY')
    check('slow click then typing lands in the cell', pg4.locator('tr[data-n="101"] input[data-f=alphaTag]').input_value().find('XY') >= 0)
    pg4.close()

    # regression: after Apply the editor must show the saved value (real client keeps edits out of talkgroupRows)
    pg6 = b.new_page(viewport={'width': 1100, 'height': 700})
    pg6.goto(BASE); pg6.wait_for_selector('#tg-table tbody tr[data-n]')
    pg6.fill('tr[data-n="101"] input[data-f=alphaTag]', 'Saved Name'); pg6.click('#dirty-apply')
    pg6.wait_for_timeout(500)
    check('after Apply the row shows the saved value', pg6.input_value('tr[data-n="101"] input[data-f=alphaTag]') == 'Saved Name', pg6.input_value('tr[data-n="101"] input[data-f=alphaTag]'))
    check('after Apply the unsaved bar is gone', pg6.locator('#dirty').is_hidden())
    pg6.close()

    # regression: an edited row must stay an in-flow table row (a CSS clash once turned it into a fixed bar)
    pg5 = b.new_page(viewport={'width': 1100, 'height': 700})
    pg5.goto(BASE); pg5.wait_for_selector('#tg-table tbody tr[data-n]')
    pg5.fill('tr[data-n="101"] input[data-f=alphaTag]', 'Edited Name')
    pos = pg5.eval_on_selector('tr[data-n="101"]', 'e=>getComputedStyle(e).position+"/"+getComputedStyle(e).display')
    check('edited row is still a table row', pos == 'static/table-row', pos)
    check('dirty bar is the only fixed footer', pg5.eval_on_selector('#dirty', 'e=>getComputedStyle(e).position') == 'fixed')
    pg5.close()

    b.close()

check('no console or page errors', not errors, '; '.join(errors)[:300])
print('\nFAILED: ' + ', '.join(fails) if fails else '\nall UI checks passed')
sys.exit(1 if fails else 0)
