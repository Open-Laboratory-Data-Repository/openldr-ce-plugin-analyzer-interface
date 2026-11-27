import { useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { LoadingState } from "@/components/ui/spinner";
import { StripedEmpty } from "@/components/ui/striped-empty";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import sample from "../fixtures/synthetic.hl7";

export function Preview() {
  const [message, setMessage] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  function edit(value) {
    setMessage(value);
    setResult(null);
    setError("");
  }
  async function inspect() {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      await window.openldr.ready;
      const data = await window.openldr.invoke("preview_result", { message });
      if (data.error) throw Error(data.error.message || data.error);
      setResult(data);
    } catch (failure) {
      setError(failure.message || "Could not preview the message.");
    } finally {
      setBusy(false);
    }
  }
  return <main className="flex min-h-full flex-col">
    <div className="flex items-start gap-2 border-b p-4">
      <Textarea id="message" aria-label="Instrument message" placeholder="Instrument message" className="min-h-40 min-w-0 flex-1 font-mono text-xs" value={message} disabled={busy} onChange={e => edit(e.target.value)} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Message actions" disabled={busy}><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => edit(sample)}>Load synthetic message</DropdownMenuItem>
          <DropdownMenuItem disabled={!message.trim()} onSelect={inspect}>Preview result</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    {error ? <p role="alert" className="p-4">{error}</p> : busy ? <LoadingState className="min-h-64"/> : result ?
      <section className="space-y-4 break-words p-4">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
          <dt>Sender</dt><dd>{result.sender}</dd>
          <dt>Message ID</dt><dd>{result.messageId}</dd>
          <dt>Filler order</dt><dd>{result.order}</dd>
          <dt>Test</dt><dd>{result.test}</dd>
        </dl>
        <ul className="divide-y border-y">{result.observations.map((o, i) =>
          <li className="space-y-1 py-3" key={i}>
            <h3 className="font-medium">{o.identifier}{o.subId && " / " + o.subId}</h3>
            <p>{o.value} {o.unit}</p>
            <p className="text-xs text-muted-foreground">Type {o.type} · Instrument status {o.status}</p>
          </li>)}</ul>
      </section> : <StripedEmpty className="min-h-64 flex-1 px-4 text-center">Paste an HL7 message or load the example, then choose Preview result.</StripedEmpty>}

  </main>;
}
