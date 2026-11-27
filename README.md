# Analyzer interface

Studio lists HL7 instruments and shows the connection and activity for each one. The companion process opens the TCP socket on the receiver computer. Laboratory holds the worksheet and review history.

## Connect several analyzers

Open Analyzers and choose Add analyzer from the dots menu. Give each instrument a stable ID, a display name, and its expected HL7 sending application (MSH-3). Select a row to inspect its connection, activity and messages. Use separate listening endpoints for instruments on the same receiver host.

Run one companion process per instrument. Set ANALYZER_ID to the ID saved in Studio, ANALYZER_FACILITY to the facility served by that process, and ANALYZER_LEDGER to its own SQLite path. Use the operator credentials described below. Connections can run on different receiver hosts. Without ANALYZER_ID, the companion serves the existing main connection and keeps its original receipt keys. The main receiver can continue using ANALYZER_SENDER until a sender is saved in Studio.

For headless use, call the analyzers entrypoint with limit and offset. Pass analyzer with the instrument ID to connection_get, connection_save, activity and received_message. Create a connection with revision zero and edit with its current revision.


## Receive and review a result

The companion uses MLLP, the HL7 framing protocol for TCP. The simulator can run on another machine with a route to the receiver. The receiver sends an application acknowledgment with the original message control ID after Laboratory saves the draft. [MLLP framing](https://hl7.eu/refactored/transport01mllp.html) · [HL7 acknowledgments](https://www.hl7.eu/HL7v2x/v251/std251/ch02.html)

Install Analyzer interface and Laboratory in the same OpenLDR. Build the companion with the build command below. The two standalone files in companion/ require Node 24. Use a private local directory for the receipt database. Keep this database when restarting the receiver.

1. Receive a synthetic specimen in Laboratory. Start work as the operator whose token the receiver uses.
2. Set ANALYZER_TOKEN to that operator's bearer token. The local development server also supports its dev administrator. Set OPENLDR_URL when the broker uses an address other than http://127.0.0.1:3000.
3. Give the receiver account analyzer.receive and bench.operate. Give console readers analyzer.monitor and administrators analyzer.configure. Start one receiver process per installation. Pass the facility's OpenLDR ID and the analyzer's sending application from MSH-3.

```sh
ANALYZER_FACILITY=FACILITY_ID ANALYZER_SENDER=SIMULATOR \
ANALYZER_LEDGER=/path/to/private/receipts.sqlite node companion/receiver.mjs
```

4. In Studio, open Analyzer interface, select the instrument in Analyzers, then choose Configure connection in its dots menu. Choose Listen, enter a local interface IP and port, and enable the connection. Save in the sheet's dots menu. The receiver checks settings every four seconds. Wait for Listening. Choose Connect instead when the analyzer listens on its own IP and port. In that mode the receiver retries a dropped connection.
5. On the simulator computer, send the message to the receiver.

```sh
ANALYZER_HOST=RECEIVER_IP ANALYZER_PORT=2575 node companion/simulator.mjs /path/to/synthetic-result.hl7
```

6. In Laboratory, open Result entry and search by specimen label. Inspect the populated value and unit. Choose Submit result for review under Record actions. Use a training assay that requires verification.
7. As a reviewer, open Review and search for the accession. Compare the reported values, then use Record actions to accept or return the result.

An AA acknowledgment means Laboratory stored the draft. The reviewer decides whether to accept it. An AE acknowledgment means delivery needs attention. Identical retries use the original receipt. A changed message with the same control ID is refused. The receiver also refuses ambiguous matches, unknown parameters, mismatched units and existing worksheet values. If the receiver stops between the broker write and its local receipt update, inspect the worksheet and its activity before retrying.

## Receiver activity

Studio shows the last reported socket state. After 20 seconds without a heartbeat, the page marks the receiver offline. Events record the timestamp, peer address and outcome. An address can identify a gateway if the simulator uses network address translation. The activity list shows metadata. In Studio, select a linked delivery outcome to open the received HL7 text. Grant analyzer.messages to readers who need the original content. Access follows the receiver facility. The updated companion stores complete UTF-8 messages with usable headers alongside their delivery outcomes. Earlier events have no stored body. Laboratory keeps the result history.

The CLI uses the same actions as Studio. Read connection_get first. Use its current revision in connection_save. A conflicting edit requires a reload.

```sh
openldr plugin call analyzer-interface connection_get
openldr plugin call analyzer-interface connection_save --input '{"revision":0,"enabled":false,"mode":"listen","ip":"127.0.0.1","port":2575}'
openldr plugin call analyzer-interface activity --input '{"offset":0,"limit":10}'
```

## Repeat the simulator exercise

In the dev stack, choose a single numeric training assay that requires review. The preparation script creates and claims a synthetic specimen, reads its result definition, and writes an HL7 file. Give each run a new accession and output filename.

```sh
node scripts/prepare-transport-demo.mjs SIM-NEW FACILITY_ID TRAINING_ASSAY_ID /tmp/sim-new.hl7
node companion/simulator.mjs /tmp/sim-new.hl7
```

The [received message](demo/simulated-result.hl7) and [review sheet](demo/02-review.png) record the SIM-MLLP-1126-A exercise. The [accepted worksheet](demo/03-reviewed.png) remains in the dev Laboratory. For a fresh exercise, run scripts/check-transport-review.mjs with the synthetic accession and screenshot folder. Set ANALYZER_FACILITY, ANALYZER_REVIEWER_TOKEN, and CHROMIUM if Playwright needs a local browser executable.

## Try the preview

Open **Analyzer interface** in Studio and select **Message preview**. Choose **Message actions**, **Load synthetic message**, then **Message actions**, **Preview result**. Order `SAMPLE-007` shows `12.40 au` and `demo signal`. Edit the input to clear the preview. The help inside the plugin follows the Studio language.

[English guide](docs/en.txt) · [Guide français](docs/fr.txt) · [Guia em português](docs/pt.txt)

For terminal use, run this in the plugin directory.

```sh
cargo run --locked --bin preview < fixtures/synthetic.hl7
```

## Supported input

Supply UTF-8 text up to 65,536 bytes. Use carriage returns, line feeds or both between segments. Send one message with standard HL7 delimiters, one MSH header, one OBR order and at least one OBX observation, in that order.

| Segment | Fields used |
|---|---|
| MSH | Sending application (3), message type (9), control ID (10), version (12). Use ORU^R01 or ORU^R01^ORU_R01 and version 2.5.1. |
| OBR | Filler order number (3) and order test (4). Both are required. |
| OBX | Type (2), observation identifier (3), optional sub-ID (4), value (5), optional unit (6), instrument status (11). |

Use NM for a finite decimal or ST for text. Each value must be present, singular and unescaped. The preview preserves decimal spelling and displays identifiers, units and statuses as sent. It skips fields outside the table. Use the source text to inspect those fields. A malformed observation rejects the whole preview.

The parser accepts one order without PID segments. The receiver removes transport framing and sends the message to the parser. The accession and catalog assay identify an existing specimen in the configured facility. Laboratory holds the draft and review history.

## Research

The existing bench importer requires an open specimen and its catalog schema. Its worksheet imports observations into draft answers. This plugin previews the sender's fields before specimen selection. [Bench worksheet](../openldr-ce-plugin-lab-bench/ui/worksheet.jsx#L71) and [bench parser](../openldr-ce-plugin-lab-bench/ui/instrument.mjs#L26).

HL7 defines ORU R01 as an unsolicited observation report. Chapter 7 specifies the order and observation fields, including the instrument's result status. Chapter 2 defines delimiters and segment framing. The sample uses the subset above. [HL7 v2.5.1 chapter 7](https://hl7.eu/HL7v2x/v251/std251/ch07.html) and [chapter 2](https://www.hl7.eu/HL7v2x/v251/std251/ch02.html).

## Build and package

Keep the Laboratory source checkout openldr-ce-plugin-lab-bench beside this plugin for its worksheet mapping rules. Use a sibling OpenLDR CE checkout named `openldr_ce` with its Studio dependencies installed. The build bundles Studio's shadcn components and the laboratory theme tokens. Install Rust with the wasm32-wasip1 target and put cargo on PATH.

```sh
cargo test --locked
cargo clippy --locked --all-targets -- -D warnings
PUBLISHER_ID=openldr-test PUBLISHER_NAME='OpenLDR test' node scripts/build.mjs
node ../openldr_ce/packages/cli/dist/index.js artifact pack dist --key "$PUBLISHER_KEY" --out bundle
```

Use your publisher identity and signing key for another installation. The build writes the WebAssembly module, UI and manifest into `dist/`. Packing writes the signed Marketplace artifact into `bundle/`. The private key stays outside the project.

## Verify Studio

With the plugin installed on the existing dev stack, run `node scripts/check-studio.mjs`. It opens Studio on port 5173, previews both synthetic observations, checks for horizontal overflow and submits an invalid message. It repeats at 1280 × 800 and 375 × 812. Set CHROMIUM to a local executable if the Playwright browser is installed separately.

The test covers the Studio iframe, broker and installed WebAssembly module. Physical analyzer interoperability, clinical validation and phone browser controls remain untested.
