import net from "node:net";
import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readInstrument } from "../../openldr-ce-plugin-lab-bench/ui/instrument.mjs";
import { bench, invoke } from "./broker.mjs";

const { ANALYZER_SENDER: legacySender, ANALYZER_FACILITY: facility, ANALYZER_LEDGER: ledger } = process.env;
const analyzer = process.env.ANALYZER_ID || "main";
if (!facility || !ledger) throw Error("Set ANALYZER_FACILITY and ANALYZER_LEDGER.");

process.umask(0o077);
const db = new DatabaseSync(ledger);
db.exec("CREATE TABLE IF NOT EXISTS receipts (key TEXT PRIMARY KEY, digest TEXT NOT NULL, specimen TEXT NOT NULL, revision INTEGER NOT NULL, accepted INTEGER NOT NULL DEFAULT 0)");
const lookup = db.prepare("SELECT * FROM receipts WHERE key = ?");
const reserve = db.prepare("INSERT INTO receipts(key,digest,specimen,revision) VALUES(?,?,?,?)");
const accept = db.prepare("UPDATE receipts SET accepted = 1 WHERE key = ?");

async function deliver(message, sender) {
  const parsed = await invoke("analyzer-interface","preview_result",{message});
  if (parsed.sender !== sender) throw Error("Unknown sending application.");
  const key = JSON.stringify([...(analyzer === "main" ? [] : [analyzer]),process.env.OPENLDR_URL || "http://127.0.0.1:3000", facility, sender, parsed.messageId]);
  const digest = createHash("sha256").update(message).digest("hex");
  const prior = lookup.get(key);
  if (prior && prior.digest !== digest) throw Error("Control ID reused for a different message.");
  if (prior?.accepted) return "Duplicate acknowledged";
  const accession = parsed.order.split("^")[0];
  const rows = await bench("queue",{q:accession,limit:100});
  if (rows.count > rows.rows.length) throw Error("Accession search is ambiguous.");
  const matches = [];
  for (const row of rows.rows.filter(r => r.facility === facility && r.accession === accession)) {
    const schema = await bench("result_form",{id:row.id});
    if ([row.test,schema.testCode,schema.loinc].includes(parsed.test.split("^")[0])) matches.push({row,schema});
  }
  if (matches.length !== 1) throw Error("Expected one matching facility, accession and assay.");
  const {row,schema} = matches[0];
  const {answers} = readInstrument(message,row,schema,schema.fields.map(() => null));
  if (row.stage !== "running" || row.owner !== rows.callerId) throw Error("Start this worksheet with the receiving operator account.");
  if (prior && prior.specimen !== row.id) throw Error("The pending receipt belongs to another specimen.");
  const revision = prior?.revision ?? row.revision;
  if (row.revision !== revision || row.draft || row.result_text || row.result_values?.length) throw Error("Worksheet already contains results or has changed.");
  if (!prior) reserve.run(key,digest,row.id,revision);
  await bench("advance",{id:row.id,revision,action:"save_draft",answers,signature:schema.signature,result:""});
  accept.run(key);
  return "Draft saved";
}

function ack(header, code) {
  const now = new Date().toISOString().replace(/[-:T]/g,"").slice(0,14) + "+0000";
  return "\x0bMSH|^~\\&|OPENLDR||" + header[2] + "|" + (header[3] || "") + "|" + now +
    "||ACK^R01^ACK|" + randomUUID() + "|" + (header[10] || "T") + "|2.5.1\rMSA|" + code + "|" + header[9] + "\r\x1c\r";
}

const control = (name,input={}) => invoke("analyzer-interface",name,{...input,analyzer});
const sockets = new Set();
let revision = -1, state = "Stopped", listener, dialing;
async function event(name,peer="",detail="",message) {
  console.log(name,peer,detail);
  try { await control("record_event",{id:randomUUID(),event:name,peer,detail,...(message === undefined ? {} : {message,facility})}); }
  catch { console.error("Could not write receiver event to OpenLDR."); }
}
function rejection(error) {
  for (const [pattern,label] of [
    [/sender|sending application/i,"Sending application mismatch"],
    [/control ID reused/i,"Message ID conflict"],
    [/facility, accession|Accession search/i,"Order or assay mismatch"],
    [/units differ/i,"Unit mismatch"], [/parameter/i,"Parameter mapping failed"],
    [/worksheet|specimen/i,"Worksheet unavailable or changed"],
  ]) if (pattern.test(error.message)) return label;
  return "Message validation or broker write failed";
}
async function handle(socket, sender) {
  const peer = socket.remoteAddress || "";
  sockets.add(socket);
  void event("Connected",peer);
  socket.once("close",() => { sockets.delete(socket); void event("Disconnected",peer); });
  socket.on("error", () => {});
  socket.setTimeout(15000, () => socket.destroy());
  let pending = Buffer.alloc(0);
  try {
    for await (const chunk of socket) {
      pending = Buffer.concat([pending,chunk]);
      while (pending.length) {
        if (pending[0] !== 11) throw Error("Expected MLLP start.");
        const end = pending.indexOf(28,1);
        if ((end < 0 ? pending.length - 1 : end - 1) > 65536) throw Error("Message exceeds 64 KiB.");
        if (end < 0 || pending.length === end + 1) break;
        if (pending[end+1] !== 13) throw Error("Invalid MLLP terminator.");
        const message = new TextDecoder("utf-8",{fatal:true}).decode(pending.subarray(1,end));
        pending = pending.subarray(end+2);
        const header = message.split(/[\r\n]/,1)[0].split("|");
        if (header[0] !== "MSH" || !/^[A-Za-z0-9._-]{1,120}$/.test(header[9] || "") ||
            ![header[2],header[3],header[10]].every(s => typeof s === "string" && /^[\x20-\x7e]{0,120}$/.test(s))) throw Error("Unusable message header.");
        let code = "AA";
        try { await event(await deliver(message,sender),peer,"",message); }
        catch (error) { code = "AE"; await event("Message refused",peer,rejection(error),message); }
        socket.write(ack(header,code));
      }
    }
    socket.end();
  } catch { socket.destroy(); await event("Transmission interrupted",peer); }
}
function stop() {
  if (listener) { listener.close(); listener = undefined; }
  if (dialing) { dialing.destroy(); dialing = undefined; }
  for (const socket of sockets) socket.destroy();
}
async function tick() {
  const desired = await control("connection_get");
  const c = desired.config;
  const sender = c.sender || legacySender;
  if (c.enabled && !sender) throw Error("Configure the expected HL7 sender.");
  if (revision !== desired.revision) {
    stop();
    revision = desired.revision;
    state = c.enabled ? "Starting" : "Disabled";
    await event(c.enabled ? "Applying settings" : "Disabled","",c.ip + ":" + c.port);
  }
  if (c.enabled && c.mode === "listen" && !listener) {
    const server = net.createServer({allowHalfOpen:true},socket => handle(socket,sender));
    listener = server;
    server.once("error",e => {
      if (listener !== server) return;
      listener = undefined;
      if (state !== "Bind failed") void event("Bind failed","",e.code || "Socket error");
      state = "Bind failed";
    });
    server.listen(c.port,c.ip,() => {
      if (listener !== server) return;
      state = "Listening";
      void event(state,"",c.ip + ":" + c.port);
    });
  }
  if (c.enabled && c.mode === "connect" && !dialing) {
    const socket = net.connect({host:c.ip,port:c.port,allowHalfOpen:true});
    dialing = socket;
    socket.setTimeout(10000, () => socket.destroy());
    socket.once("connect",() => {state="Connected"; void handle(socket,sender);});
    socket.once("error",e => {
      if (dialing === socket && state !== "Retrying") void event("Connection failed",c.ip,e.code || "Socket error");
    });
    socket.once("close",() => {if (dialing === socket) {dialing=undefined;state="Retrying";}});
  }
  await control("heartbeat",{revision,state:sockets.size ? "Connected" : state,stamp:new Date().toISOString()});
}
for (;;) {
  try { await tick(); } catch (e) { console.error("Connection settings unavailable:",e.message); }
  await new Promise(resolve => setTimeout(resolve,4000));
}
