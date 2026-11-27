import {writeFile} from "node:fs/promises";
import {bench} from "../transport/broker.mjs";

const [accession, facility, test, destination] = process.argv.slice(2);
if (!accession?.startsWith("SIM-") || !facility || !test || !destination) throw Error("Pass SIM- accession, synthetic facility ID, numeric training assay ID and output HL7 path.");
const matches = await bench("queue",{q:accession,limit:100});
if (matches.rows.some(row => row.accession === accession)) throw Error("Choose a new synthetic accession.");
const {id} = await bench("receive",{accession,facility,test});
const schema = await bench("result_form",{id});
if (schema.verification !== true || schema.fields.length !== 1 || schema.fields[0].resultType !== "numeric") throw Error("Choose a single numeric training assay with review enabled.");
await bench("advance",{id,revision:1,action:"claim"});
const field = schema.fields[0];
const unit = (field.unit || "").replace(/[|^~\\&]/g, c => "\\" + ({"|":"F","^":"S","~":"R","\\":"E","&":"T"})[c] + "\\");
const timestamp = new Date().toISOString().replace(/[-:T]/g,"").slice(0,14)+"+0000";
const hl7 = [
  "MSH|^~\\&|SIMULATOR||OPENLDR||"+timestamp+"||ORU^R01|"+accession+"-01|T|2.5.1",
  "OBR|1||"+accession+"|"+schema.testCode,
  "OBX|1|NM|"+field.code+"^^"+field.system+"||7.2|"+unit+"|||||F",
].join("\r")+"\r";
await writeFile(destination,hl7,{flag:"wx"});
console.log(JSON.stringify({accession,id,test:schema.testCode,parameter:field.label,unit:field.unit}));
