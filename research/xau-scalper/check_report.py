import sys
sys.stdout.reconfigure(encoding='utf-8')
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
with sync_playwright() as p:
    br=p.chromium.launch(channel='msedge',headless=True)
    page=br.new_page(viewport={'width':1380,'height':940})
    errors=[]
    page.on('pageerror',lambda err:errors.append(str(err)))
    page.goto((root/'XAUUSD.html').as_uri())
    page.wait_for_timeout(300)
    def snap(name):
        page.screenshot(path=str(root/'cache'/(name+'.png')))
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    snap('overview')
    print('initial',errors,page.locator('#trade').input_value(),page.locator('#total').inner_text(),flush=True)
    assert page.locator('#ranking tr').count()==192
    page.get_by_text('All years',exact=True).click()
    assert '30.15' in page.locator('#total').inner_text()
    page.get_by_text('Final test',exact=True).click()
    page.locator('#curve').hover()
    assert page.locator('#cursor text').count()==3
    with page.expect_download() as d: page.locator('#export').click()
    assert len(d.value.path().read_text().splitlines())==291
    page.locator('#jump button').nth(1).click()
    assert '23.25' in page.locator('#quote').inner_text()
    page.evaluate("document.querySelector('#review').scrollIntoView({behavior:'instant'})")
    page.wait_for_timeout(450)
    snap('replay')
    page.locator('#prev').click()
    page.locator('#next').click()
    page.locator('#trade').select_option('0')
    assert 'Unavailable' in page.locator('#quote').inner_text()
    page.locator('#size').select_option('1000')
    assert '237' in page.locator('#sim').inner_text()
    page.locator('#size').select_option('10000')
    page.locator('#filter').select_option('London breakout')
    assert page.locator('#ranking tr').count()==6
    page.set_viewport_size({'width':390,'height':844})
    page.evaluate("scrollTo({top:0,behavior:'instant'})")
    page.wait_for_timeout(400)
    snap('phone')
    page.evaluate("document.querySelector('#review').scrollIntoView({behavior:'instant'})")
    page.wait_for_timeout(400)
    snap('phone-entry')
    assert not errors,errors
    print('Desktop, mobile, replay, quotes, CSV, balances and model search OK')
    br.close()

