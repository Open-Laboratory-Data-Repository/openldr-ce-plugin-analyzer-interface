import {createRequire} from "node:module";
const {chromium}=createRequire(new URL("../../openldr_ce/e2e/package.json",import.meta.url))("@playwright/test");
const [ip,port,dir]=process.argv.slice(2);
if(!ip||!port||!dir)throw Error("Pass a local listener IP, port and existing capture directory.");
const b=await chromium.launch({executablePath:process.env.CHROMIUM});
try{
 const p=await b.newPage({viewport:{width:1280,height:900}});
 await p.goto("http://127.0.0.1:5173/studio/x/analyzer-interface");
 const f=p.frameLocator("iframe");
 await f.getByRole("row").filter({has:f.getByRole("cell",{name:"main",exact:true})}).getByRole("button").click();
 await f.getByRole("button",{name:"Actions",exact:true}).click();
 await f.getByRole("menuitem",{name:"Configure connection"}).click();
 const sheet=f.getByRole("dialog");
 await sheet.getByLabel("IP address").fill(ip);
 await sheet.getByLabel("Port",{exact:true}).fill(port);
 await sheet.getByRole("switch").setChecked(true);
 await sheet.screenshot({path:dir+"/connection-settings.png"});
 await sheet.getByRole("button",{name:"Actions"}).click();
 await f.getByRole("menuitem",{name:"Save",exact:true}).click();
 await f.getByRole("status").filter({hasText:"Listening"}).waitFor({timeout:35000});
 console.log("Studio saved the endpoint and the receiver reported Listening.");
} finally {await b.close();}
