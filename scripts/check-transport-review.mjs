import {bench} from "../transport/broker.mjs";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {join} from "node:path";
import {mkdir} from "node:fs/promises";
const {chromium} = createRequire(new URL("../../openldr_ce/e2e/package.json",import.meta.url))("@playwright/test");
const [accession, destination] = process.argv.slice(2);
const reviewer = process.env.ANALYZER_REVIEWER_TOKEN;
if (!accession?.startsWith("SIM-") || !destination || !reviewer) throw Error("Pass a synthetic accession, screenshot folder and ANALYZER_REVIEWER_TOKEN.");
await mkdir(destination,{recursive:true});
const browser = await chromium.launch({executablePath:process.env.CHROMIUM});
async function open(tab,search,token) {
  const page = await browser.newPage({viewport:{width:1440,height:1050}});
  page.setDefaultTimeout(12000);
  const base = "http://127.0.0.1:5173";
  if (token) await page.route(base+"/api/**", route => route.continue({headers:{...route.request().headers(),authorization:"Bearer "+token}}));
  await page.goto(base+"/studio/x/lab-bench");
  const frame = page.frameLocator('iframe[title="plugin-lab-bench"]');
  await frame.locator(".department-nav").waitFor();
  const trigger = frame.getByRole("tab",{name:tab,exact:true});
  if (await trigger.isVisible()) await trigger.click();
  else {
    await frame.getByRole("combobox",{name:"Laboratory department"}).click();
    await frame.getByRole("option",{name:tab,exact:true}).click();
  }
  await frame.getByRole("searchbox",{name:search}).fill(accession);
  await frame.getByRole("button",{name:accession,exact:true}).click();
  return frame;
}
async function action(frame,name) {
  await frame.getByRole("button",{name:"Record actions"}).click();
  await frame.getByRole("menuitem",{name,exact:true}).click();
}
try {
  const page = await bench("queue",{q:accession});
  const specimen = page.rows.find(row => row.accession === accession && row.facility === process.env.ANALYZER_FACILITY);
  if (!specimen) throw Error("Synthetic specimen missing at the configured facility.");
  if (specimen.stage === "running") {
    const operator = await open("Result entry","Search specimen label",process.env.ANALYZER_TOKEN);
    const sheet = operator.getByRole("dialog");
    await sheet.locator('input[value="7.2"]').waitFor();
    await sheet.screenshot({path:join(destination,"01-received.png")});
    await action(operator,"Submit result for review");
    await sheet.getByRole("status").filter({hasText:"Submitted for review"}).waitFor();
  }
  const review = await open("Review","Search review accession",reviewer);
  const detail = review.getByRole("dialog");
  await detail.getByText("7.2 10^9/L",{exact:true}).waitFor();
  if (specimen.stage !== "completed") {
    await detail.screenshot({path:join(destination,"02-review.png")});
    await action(review,"Accept result");
    await detail.getByRole("status").filter({hasText:"Reviewed"}).waitFor();
  }
  await detail.getByText("7.2 10^9/L",{exact:true}).waitFor();
  await detail.screenshot({path:join(destination,"03-reviewed.png")});
  const {rows} = await bench("history",{id:specimen.id});
  const accepted = rows.find(r => r.action === "accept");
  assert(accepted && accepted.actor_id !== rows.find(r => r.action === "handoff").actor_id);
  console.log(accession + " showed the received value, entered Review and was accepted.");
} finally {await browser.close();}
