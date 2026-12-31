#!/usr/bin/env python3
"""Optional actual Chromium responsive smoke test; runtime stays dependency-free.

Development only: install Playwright and its Chromium or set
RESPONSIVE_CHROMIUM=/path/to/installed/chromium, then run this file.
Checks Chromium's CSS viewports and mobile/touch emulation, not Safari/iOS,
Firefox, real hardware, or every possible resolution.
"""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAGES = (
    ("index.html", "#demo", "#report", "#kpis", "5.7143"),
    ("reconcile.html", "#demo2", "#report2", "#keyStats", "5"),
    ("budget.html", "#demo", "#result", "#metrics", "6\u00a0800,00"),
    ("drivers.html", "#drivers-demo", "#drivers-results", "#drivers-content", "+30"),
    ("experiments.html", "#example-clean", "#experiment-result", "#verdict", "Рост выше"),
)
VIEWPORTS = (
    (320, 568, True, 2), (360, 800, True, 3), (390, 844, True, 3),
    (430, 932, True, 3), (768, 1024, True, 2), (844, 390, True, 3),
    (800, 600, False, 1), (1024, 768, False, 1), (1280, 720, False, 1),
    (1440, 900, False, 1), (1920, 1080, False, 1), (2560, 1440, False, 1),
)


def no_page_overflow(page):
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), (
        page.url, page.evaluate("({width:innerWidth,scroll:document.documentElement.scrollWidth})")
    )


def scroll_regions(page):
    page.wait_for_function("""() => [...document.querySelectorAll('.scroll,.driver-table')]
      .filter(n=>n.clientWidth>0).every(n=>n.dataset.overflow===String(n.scrollWidth>n.clientWidth+1))""")
    for node in page.locator(".scroll,.driver-table").all():
        if not node.is_visible():
            continue
        info = node.evaluate("""n => {
          const hint=document.getElementById((n.getAttribute('aria-describedby')||'').split(' ').at(-1));
          return {wide:n.scrollWidth>n.clientWidth+1,marked:n.dataset.overflow,
                  tabindex:n.getAttribute('tabindex'),name:n.getAttribute('aria-label'),
                  hint:!!hint&&!hint.hidden,role:n.getAttribute('role')};
        }""")
        if info["wide"]:
            assert info["tabindex"] == "0" and info["name"] and info["hint"] and info["role"] == "region", info
            node.focus()
            node.evaluate("n=>{n.scrollLeft=0}")
            page.keyboard.press("ArrowRight")
            page.wait_for_function("n=>n.scrollLeft>0",arg=node.element_handle(),timeout=2500)


def verify_viewport(browser, width, height, touch, dpr):
    context = browser.new_context(viewport={"width": width, "height": height},
                                  device_scale_factor=dpr, is_mobile=touch, has_touch=touch,
                                  offline=True)
    page = context.new_page()
    errors, remote = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: remote.append(r.url) if r.url.startswith(("http:", "https:")) else None)
    for path, button, result, value, expected in PAGES:
        page.goto((ROOT/path).as_uri())
        no_page_overflow(page)
        assert page.locator("#suite-navigation a").count() == len(PAGES)
        assert page.locator("#suite-navigation [aria-current=page]").get_attribute("href") == path
        page.keyboard.press("Tab")
        assert page.locator("#suite-navigation a").first.evaluate("n=>getComputedStyle(n).outlineColor") == "rgb(148, 81, 12)"
        page.locator(button).click()
        assert page.locator(result).is_visible(), path
        assert expected in page.locator(value).inner_text(), (path, page.locator(value).inner_text())
        # After explicit demos, the result is visible rather than waiting below
        # several screens of input fields.
        page.wait_for_function("""selector=>{
          const p=document.querySelector(selector),h=p.querySelector('.sectionhead h2,h2,h3')||p;
          const r=h.getBoundingClientRect();return r.bottom>0&&r.top<innerHeight;
        }""", arg=result)
        no_page_overflow(page)
        scroll_regions(page)
        for selector in ["select","input:not([type=checkbox]):not([type=radio])","button"]:
            for control in page.locator(selector).all():
                if control.is_visible():
                    dimensions=control.evaluate("n=>({height:n.getBoundingClientRect().height,font:parseFloat(getComputedStyle(n).fontSize)})")
                    assert dimensions["height"]>=43 and dimensions["font"]>=15.9,(path,selector,dimensions)
        no_page_overflow(page)
    # Reconcile very long filenames also at narrow and small desktop layouts.
    if width in (320,800):
        page.goto((ROOT/"reconcile.html").as_uri())
        csv="date,campaign,spend\n2027-01-01,"+"X"*256+",100\n"
        for side in ("a","b"):
            page.locator("#"+side+"file").set_input_files({"name":"A"*170+".csv","mimeType":"text/csv","buffer":csv.encode()})
        page.wait_for_function("""() => ['aname','bname'].every(id=>document.getElementById(id).textContent.endsWith('.csv'))""")
        no_page_overflow(page)
        page.locator("#scope").check()
        page.locator('[name=metric][value=spend]').check()
        page.locator("#run").click()
        assert page.locator("#report2").is_visible()
        no_page_overflow(page)
        scroll_regions(page)
    # Localized error state on the single-file audit.
    if width == 320:
        page.goto((ROOT/"index.html").as_uri())
        page.locator("#file").set_input_files({"name":"empty.csv","mimeType":"text/csv","buffer":b""})
        page.wait_for_function("document.getElementById('status').textContent.includes('CSV-файл пуст')")
        assert page.locator("#report").is_hidden()
        no_page_overflow(page)
    assert not errors and not remote,(width,height,errors,remote)
    context.close()
    print(f"PASS {width}x{height} {'touch' if touch else 'desktop'} DPR {dpr}: five tools, results, scroll regions, controls, local-only")


def regression():
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        with p.chromium.launch(executable_path=os.getenv("RESPONSIVE_CHROMIUM"),args=["--disable-gpu"]) as browser:
            print("Chromium",browser.version)
            for viewport in VIEWPORTS:
                verify_viewport(browser,*viewport)


if __name__=="__main__":
    regression()
