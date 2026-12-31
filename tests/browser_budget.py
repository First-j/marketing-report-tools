#!/usr/bin/env python3
"""Optional Chromium UI regression check. Install Playwright and its Chromium,
or set BUDGET_CHROMIUM=/path/to/chromium. No network is used by the page."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CSV = (ROOT / "examples/budget-demo.csv").read_text(encoding="utf-8")

def payload(name, text):
    return {"name": name, "mimeType": "text/csv", "buffer": text.encode("utf-8") if isinstance(text,str) else text}

def regression():
    from playwright.sync_api import sync_playwright, expect
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path=os.getenv("BUDGET_CHROMIUM"), args=["--disable-gpu"])
        page = browser.new_page(viewport={"width":390,"height":844}, offline=True)
        external, errors = [], []
        page.on("request",lambda r: external.append(r.url) if r.url.startswith(("https:","http:")) else None)
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.goto((ROOT/"budget.html").as_uri())
        expect(page.locator("#result-source")).to_contain_text("Синтетический пример")
        expect(page.locator("#finding")).to_have_text("Расход идёт быстрее плана")
        expect(page.locator("#calendar tr")).to_have_count(14)
        expect(page.locator("#metrics")).to_contain_text("5 200,00")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.locator("#gap-demo").click()
        expect(page.locator("#calendar tr[data-status=missing]")).to_have_count(1)
        expect(page.locator("#calendar tr[data-status=partial]")).to_have_count(1)
        expect(page.locator("#scenarios")).to_contain_text("Сценарии скрыты")
        page.locator("#file").set_input_files(payload("bad.csv", b"\xff\xff"))
        expect(page.locator("#status")).to_contain_text("UTF-8")
        expect(page.locator("#daily")).to_have_value("")
        expect(page.locator("#calculate")).to_be_disabled()
        expect(page.locator("#result")).to_be_hidden()
        page.locator("#budget-form").dispatch_event("submit")
        expect(page.locator("#result")).to_be_hidden()
        page.locator("#daily").fill(CSV)
        page.locator("#calculate").click()
        expect(page.locator("#finding")).to_have_text("Расход идёт быстрее плана")
        page.locator("#file").set_input_files(payload("oversize.csv","a"*(256*1024+1)))
        expect(page.locator("#status")).to_contain_text("Файл больше")
        expect(page.locator("#daily")).to_have_value("")
        expect(page.locator("#calculate")).to_be_disabled()

        # Keep two file reads pending to reproduce deterministic async races.
        page.evaluate("""() => {
          const read = File.prototype.arrayBuffer;
          window.releaseFile = {};
          File.prototype.arrayBuffer = function(){
            const self=this;
            return new Promise((resolve,reject)=>{
              releaseFile[self.name]=()=>read.call(self).then(resolve,reject);
            });
          };
        }""")
        page.locator("#demo").click()
        page.locator("#file").set_input_files(payload("old.csv", CSV.replace("1250,final","9999,final",1)))
        expect(page.locator("#daily")).to_be_disabled()
        expect(page.locator("#daily")).to_have_value("")
        expect(page.locator("#calculate")).to_be_disabled()
        page.locator("#budget-form").dispatch_event("submit")
        expect(page.locator("#result")).to_be_hidden()
        page.locator("#file").set_input_files(payload("new.csv", CSV))
        page.locator("#budget").fill("13000")  # valid edit while import loads
        expect(page.locator("#calculate")).to_be_disabled()
        page.evaluate("window.releaseFile['new.csv']()")
        expect(page.locator("#daily")).to_have_value(CSV)
        expect(page.locator("#calculate")).to_be_enabled()
        page.evaluate("window.releaseFile['old.csv']()")
        expect(page.locator("#daily")).to_have_value(CSV)
        page.locator("#calculate").click()
        expect(page.locator("#metrics")).to_contain_text("6 200,00")
        expect(page.locator("#result-source")).to_contain_text("CSV из выбранного файла.")
        # Cancel a pending import by starting fresh.
        page.locator("#file").set_input_files(payload("third.csv", CSV))
        expect(page.locator("#calculate")).to_be_disabled()
        page.locator("#clear-input").click()
        page.evaluate("window.releaseFile['third.csv']()")
        expect(page.locator("#daily")).to_have_value("")
        expect(page.locator("#calculate")).to_be_disabled()
        expect(page.locator("#budget")).to_have_value("")
        expect(page.locator("#result")).to_be_hidden()
        page.locator("#demo").click()
        expect(page.locator("#result-source")).to_contain_text("Синтетический пример")
        assert not external and not errors,(external,errors)
        browser.close()
    print("PASS: offline budget UI, synthetic source, invalid/oversize replacement, blocked pending submit, new upload wins race, clear cancels pending upload.")

if __name__=="__main__":
    regression()
