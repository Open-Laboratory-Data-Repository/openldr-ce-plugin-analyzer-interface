import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(new URL("../../openldr_ce/e2e/package.json", import.meta.url));
const { chromium } = require("@playwright/test");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
try {
  for (const viewport of [{width:1280,height:800},{width:375,height:812}]) {
    const page = await browser.newPage({viewport});
    await page.goto("http://127.0.0.1:5173/studio/x/analyzer-interface");
    const frame = page.frameLocator("iframe");
    const lastRow = frame.locator("tbody tr").last();
    await lastRow.waitFor();
    assert.equal(await lastRow.evaluate(row => getComputedStyle(row).borderBottomWidth), "1px");
    await frame.getByRole("tab",{name:"Message preview",exact:true}).click();
    await frame.getByPlaceholder("Instrument message", {exact:true}).waitFor();
    assert.equal(await frame.getByRole("heading", {name:"Message preview", exact:true}).count(), 0);
    const menu = frame.getByRole("button", {name:"Message actions"});
    await menu.click({timeout:12000});
    await frame.getByRole("menuitem",{name:"Load synthetic message"}).click();
    await menu.click();
    await frame.getByRole("menuitem",{name:"Preview result"}).click();
    await frame.getByText("12.40 au",{exact:true}).waitFor();
    await frame.getByText("demo signal",{exact:true}).waitFor();
    assert(await frame.locator("html").evaluate(el=>el.scrollWidth <= el.clientWidth));
    await frame.getByLabel("Instrument message").fill("invalid");
    await menu.click();
    await frame.getByRole("menuitem",{name:"Preview result"}).click();
    await frame.getByRole("alert").waitFor();
    assert.equal(await frame.getByText("12.40 au",{exact:true}).count(),0);
    console.log(viewport.width + "x" + viewport.height + ": preview, rejection and width passed");
    await page.close();
  }
} finally {
  await browser.close();
}
