"""Local browser QA. No broker or external network access."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import sys
ROOT=Path(__file__).resolve().parent
TARGET=ROOT/'XAUUSD-Retest.html'
def review(path=TARGET):
    with sync_playwright() as p:
        br=p.chromium.launch(channel='msedge',headless=True)
        page=br.new_page(viewport={'width':1420,'height':930},device_scale_factor=1)
        failures=[]
        page.on('pageerror',lambda event:failures.append(str(event)))
        page.on('console',lambda msg:failures.append(msg.text) if msg.type=='error' else None)
        page.on('request',lambda req:failures.append('Unexpected network') if req.url.startswith(('http://','https://')) else None)
        page.goto(path.as_uri(),wait_until='load')
        def snap(label):
            page.wait_for_timeout(125)
            page.screenshot(path=str(ROOT/'cache'/('review_'+label+'.png')))
            print(label,'page',page.evaluate('[innerWidth,document.documentElement.scrollWidth]'),'errors',failures[:2],flush=True)
        if failures:print(failures,flush=True)
        page.set_default_timeout(3000)
        if 'session' in page.url:snap('session');page.locator('[data-nav=replay]').click()
        snap('desktop')
        page.locator('[data-nav=results]').click()
        snap('results')
        page.locator('[data-nav=rules]').click()
        snap('rules')
        page.locator('[data-nav=replay]').click()
        page.set_viewport_size({'width':390,'height':844})
        snap('phone')
        page.set_viewport_size({'width':1280,'height':720})
        page.locator('#model').select_option('B')
        page.locator('[data-step="0"]').click()
        snap('origin')
        br.close()
        if failures:raise ValueError(failures)
if __name__=='__main__':review(ROOT/sys.argv[1] if len(sys.argv)>1 else TARGET)
