import {useEffect,useRef,useState} from "react";
import {createRoot} from "react-dom/client";
import {Copy,MoreHorizontal} from "lucide-react";
import "./table-language";
import {Preview} from "./preview";
import {Tabs,TabsList,TabsTrigger,TabsContent} from "@/components/ui/tabs";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Switch} from "@/components/ui/switch";
import {Select,SelectTrigger,SelectContent,SelectValue,SelectItem} from "@/components/ui/select";
import {Sheet,SheetHeader,SheetTitle,SheetDescription,SheetContent} from "@/components/ui/sheet";
import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuItem} from "@/components/ui/dropdown-menu";
import {Table,TableHeader,TableBody,TableRow,TableCell,TableHead} from "@/components/ui/table";
import {TablePagination} from "@/components/ui/table-pagination";
import {LoadingState} from "@/components/ui/spinner";
import {StripedEmpty} from "@/components/ui/striped-empty";

import english from "../docs/en.txt";
import french from "../docs/fr.txt";
import portuguese from "../docs/pt.txt";

const labels={
  fr:["Connexion","Aperçu du message","Actions","Configurer la connexion","Mode","Écouter","Se connecter","Adresse IP","Port","Activé","Enregistrer","Fermer","Activité du récepteur","Heure","Événement","Aucune activité du récepteur.","Récepteur hors ligne","Application en attente","Adresse et port du récepteur ou de l’analyseur."],
  pt:["Ligação","Pré-visualizar mensagem","Ações","Configurar ligação","Modo","Escutar","Ligar","Endereço IP","Porta","Ativo","Guardar","Fechar","Atividade do recetor","Hora","Evento","Sem atividade do recetor.","Recetor offline","A aguardar aplicação","Endereço e porta do recetor ou do analisador."],
  en:["Connection","Message preview","Actions","Configure connection","Mode","Listen","Connect","IP address","Port","Enabled","Save","Close","Receiver activity","Time","Event","No receiver activity yet.","Receiver offline","Waiting for receiver","Set the address and port for the receiver or analyzer."]
};
const locale=window.openldr.locale?.split("-")[0] || "en";
const words = ({
  en:["Analyzers","Add analyzer","Analyzer name","Analyzer ID","HL7 sender (MSH-3)","Endpoint","Back to analyzers","Use this ID when starting the instrument receiver."],
  fr:["Analyseurs","Ajouter un analyseur","Nom de l’analyseur","Identifiant de l’analyseur","Émetteur HL7 (MSH-3)","Adresse et port","Retour aux analyseurs","Utilisez cet identifiant au démarrage du récepteur."],
  pt:["Analisadores","Adicionar analisador","Nome do analisador","ID do analisador","Emissor HL7 (MSH-3)","Endereço e porta","Voltar aos analisadores","Use este ID ao iniciar o recetor."]
})[locale];
const [analyzers,addAnalyzer,nameLabel,idLabel,senderLabel,endpointLabel,back,idHelp]=words || ["Analyzers","Add analyzer","Analyzer name","Analyzer ID","HL7 sender (MSH-3)","Endpoint","Back to analyzers","Use this ID when starting the instrument receiver."];
const [connection,preview,actions,configure,mode,listen,connect,ip,port,enabled,save,close,activity,time,event,empty,offline,pending,description]=labels[locale]||labels.en;
async function invoke(name,input={}) {
  const r=await window.openldr.invoke(name,input);
  if(r?.error) throw Error(r.error.message||r.error);
  return r;
}
function Menu({items,triggerRef}) {return <DropdownMenu><DropdownMenuTrigger asChild><Button ref={triggerRef} aria-label={actions} variant="ghost" size="icon"><MoreHorizontal/></Button></DropdownMenuTrigger><DropdownMenuContent align="end">{items.map(([label,run,disabled])=><DropdownMenuItem key={label} disabled={disabled} onSelect={run}>{label}</DropdownMenuItem>)}</DropdownMenuContent></DropdownMenu>}
function Settings({initial,finish}) {
  const [cfg,set]=useState(initial.config),[err,fail]=useState(""),[busy,wait]=useState(false);
  const [id,setId]=useState(initial.id || "");
  function change(key,value){set(v=>({...v,[key]:value}));}
  async function submit(){wait(true);try{await invoke("connection_save",{...cfg,analyzer:id.trim(),port:Number(cfg.port),revision:initial.revision});finish(id.trim());}catch(e){fail(e.message);}finally{wait(false);}}
  return <SheetContent hideClose className="h-dvh w-full gap-4 p-4 sm:max-w-md"><SheetHeader className="pr-12"><SheetTitle>{initial.id ? configure : addAnalyzer}</SheetTitle><SheetDescription>{description}</SheetDescription></SheetHeader>
    <div className="absolute right-3 top-3"><Menu items={[[save,submit,busy || !id.trim() || (!initial.id && id.trim()==="main")],[close,()=>finish(),busy]]}/></div>
    <div className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-3">
    <Label htmlFor="instrument-id">{idLabel}</Label><div><Input id="instrument-id" value={id} disabled={!!initial.id} maxLength={64} onChange={e=>setId(e.target.value)}/><p className="text-xs text-muted-foreground">{idHelp}</p></div>
    <Label htmlFor="instrument-name">{nameLabel}</Label><Input id="instrument-name" value={cfg.name || ""} maxLength={120} onChange={e=>change("name",e.target.value)}/>
    <Label htmlFor="sender">{senderLabel}</Label><Input id="sender" value={cfg.sender || ""} maxLength={120} onChange={e=>change("sender",e.target.value)}/>
    <Label htmlFor="mode">{mode}</Label><Select value={cfg.mode} onValueChange={v=>change("mode",v)}><SelectTrigger id="mode"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="listen">{listen}</SelectItem><SelectItem value="connect">{connect}</SelectItem></SelectContent></Select>
    <Label htmlFor="ip">{ip}</Label><Input id="ip" value={cfg.ip} onChange={e=>change("ip",e.target.value)}/>
    <Label htmlFor="port">{port}</Label><Input id="port" inputMode="numeric" value={cfg.port} onChange={e=>change("port",e.target.value)}/>
    <Label htmlFor="enabled">{enabled}</Label><Switch id="enabled" checked={cfg.enabled} onCheckedChange={v=>change("enabled",v)}/></div>{err&&<p role="alert">{err}</p>}</SheetContent>;
}
const receivedLabel = ({fr:"Message HL7 reçu",pt:"Mensagem HL7 recebida"})[locale] || "Received HL7 message";
function ReceivedMessage({row,analyzer,restoreFocus}) {
  const [body,setBody] = useState(null);
  const [error,setError] = useState("");
  const [copyStatus,setCopyStatus] = useState("");
  const [copyLabel,copied,copyFailed] = ({
    fr:["Copier le message","Message copié","Sélectionnez le message pour le copier."],
    pt:["Copiar mensagem","Mensagem copiada","Selecione a mensagem para a copiar."]
  })[locale] || ["Copy message","Message copied","Select the message to copy it."];
  async function copyMessage() {
    // A sandboxed plugin can lack the async clipboard API. Copy during the menu gesture.
    function putMessage(event) {
      event.clipboardData.setData("text/plain",body);
      event.preventDefault();
    }
    document.addEventListener("copy",putMessage);
    try {
      if (!document.execCommand("copy")) await navigator.clipboard.writeText(body);
      setCopyStatus(copied);
    } catch {
      setCopyStatus(copyFailed);
    } finally {
      document.removeEventListener("copy",putMessage);
    }
  }
  useEffect(() => {
    let active = true;
    invoke("received_message",{id:row.id,analyzer}).then(data => {
      if (active) setBody(data.message);
    }).catch(failure => { if (active) setError(failure.message); });
    return () => { active = false; };
  },[row.id,analyzer]);
  return <SheetContent onCloseAutoFocus={restoreFocus} className="flex h-dvh w-full max-w-full flex-col sm:max-w-3xl">
    <SheetHeader className="pr-8"><div className="flex flex-wrap items-center justify-between gap-2"><SheetTitle>{receivedLabel}</SheetTitle>
        <Button variant="ghost" size="sm" disabled={body === null} onClick={copyMessage}><Copy aria-hidden="true" size={16}/>{copyLabel}</Button></div>
      <SheetDescription>{new Date(row.created_at).toLocaleString(locale)} · {row.event} · {row.peer}</SheetDescription>
    </SheetHeader>
    {copyStatus && <p role="status" className="text-xs text-muted-foreground">{copyStatus}</p>}
    {error ? <p role="alert">{error}</p> : body === null ? <LoadingState/> :
      <pre dir="ltr" className="min-h-0 overflow-auto whitespace-pre-wrap break-all font-mono text-sm">{body.replace(/\r\n?/g,"\n")}</pre>}
  </SheetContent>;
}
function App(){
  const [page,paginate]=useState(0),[size,resize]=useState(10),[data,set]=useState(),[err,fail]=useState(""),[sheet,open]=useState(),[refresh,reload]=useState(0);
  const [selected,select]=useState(null);
  const [directory,setDirectory]=useState(null);
  const [listPage,setListPage]=useState(0),[listSize,setListSize]=useState(10);
  function selectInstrument(id) {
    select(id);
    set(undefined);
    paginate(0);
    fail("");
  }
  const [messageRow,showMessage]=useState(null);
  const messageButton=useRef(null);
  const pageMenu=useRef(null);
  const [guideOpen,setGuideOpen]=useState(false);
  const guideLabel=({fr:"Guide d’utilisation",pt:"Guia do utilizador"})[locale] || "User guide";
  const caps=window.openldr.capabilities || [];
  const canConfigure=caps.includes("analyzer.configure");
  useEffect(()=>{let live=true,timer;
    async function read(){
      try {
        if(selected) {
          const [settings,log]=await Promise.all([
            invoke("connection_get",{analyzer:selected}),
            invoke("activity",{analyzer:selected,limit:size,offset:page*size})
          ]);
          if(live) set({settings,log});
        } else {
          const result=await invoke("analyzers",{limit:listSize,offset:listPage*listSize});
          if(live) setDirectory(result);
        }
        if(live) fail("");
      } catch(e){if(live)fail(e.message);}
      finally{if(live)timer=setTimeout(read,4000);}
    }
    read();return()=>{live=false;clearTimeout(timer);};
  },[selected,page,size,listPage,listSize,refresh]);
  const cfg=data?.settings.config,rt=data?.settings.runtime;
  const status=!rt || Date.now()-Date.parse(rt.stamp)>20000 ? offline : rt.revision!==data.settings.revision ? pending : rt.state;
  return <Tabs defaultValue="connection" className="flex h-dvh min-w-0 flex-col overflow-hidden"><div className="flex items-center justify-between border-b pr-1"><TabsList><TabsTrigger value="connection">{analyzers}</TabsTrigger><TabsTrigger value="preview">{preview}</TabsTrigger></TabsList>
    <Menu triggerRef={pageMenu} items={[...(canConfigure ? (selected
      ? [[configure,()=>open({...data.settings,id:selected}),!data]]
      : [[addAnalyzer,()=>open({revision:0,config:{enabled:false,mode:"listen",ip:"127.0.0.1",port:2575}})]]) : []),[guideLabel,()=>setGuideOpen(true)]]}/></div>
    <TabsContent value="connection" className="flex min-h-0 flex-col data-[state=inactive]:hidden">
    {err&&<p className="p-3" role="alert">{err}</p>}{selected && <div className="flex items-center gap-3 border-b px-3 py-1"><Button variant="ghost" onClick={()=>selectInstrument(null)}>{back}</Button><strong>{data?.settings.config.name || selected}</strong></div>}
    {!selected && directory && <>
      <Table wrapperClassName="min-h-0 flex-1"><TableHeader><TableRow><TableHead>{nameLabel}</TableHead><TableHead>{idLabel}</TableHead><TableHead>{endpointLabel}</TableHead></TableRow></TableHeader>
        <TableBody className="[&_tr:last-child]:border-b">{directory.rows.map(row=><TableRow key={row.id}>
          <TableCell><Button variant="link" className="h-auto p-0" onClick={()=>selectInstrument(row.id)}>{row.config.name || row.id}</Button></TableCell>
          <TableCell>{row.id}</TableCell><TableCell>{row.config.ip}:{row.config.port}</TableCell>
        </TableRow>)}</TableBody></Table>
      <TablePagination page={listPage} pageSize={listSize} total={directory.count} onPageChange={setListPage} onPageSizeChange={n=>{setListSize(n);setListPage(0);}}/>
    </>}
    {!(selected ? data : directory)&&!err&&<LoadingState/>}
    {selected&&data&&<><section className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3"><div><h2 className="font-semibold">HL7 / MLLP</h2><p>{cfg.mode==="listen"?listen:connect} · {cfg.ip.includes(":")?"["+cfg.ip+"]":cfg.ip}:{cfg.port}</p></div><p role="status">{status}</p></section>
    <h2 className="px-4 py-3 font-semibold">{activity}</h2>
    {data.log.rows.length ? <Table wrapperClassName="min-h-0 flex-1"><TableHeader><TableRow><TableHead>{time}</TableHead><TableHead>{event}</TableHead></TableRow></TableHeader><TableBody className="[&_tr:last-child]:border-b">{data.log.rows.map(r=><TableRow key={r.id}><TableCell>{new Date(r.created_at).toLocaleString(locale)}</TableCell><TableCell>{r.hasMessage && caps.includes("analyzer.messages") ? <Button variant="ghost" className="h-auto p-0 text-left text-primary underline" onClick={e=>{messageButton.current=e.currentTarget;showMessage(r);}}>{r.event}</Button> : r.event}<div className="break-all text-xs text-muted-foreground">{[r.peer,r.detail].filter(Boolean).join(" · ")}</div></TableCell></TableRow>)}</TableBody></Table>:<StripedEmpty className="min-h-0 flex-1">{empty}</StripedEmpty>}
    <footer className="shrink-0 [&>div]:min-h-[calc(3.25rem+1px)]"><TablePagination page={page} pageSize={size} total={data.log.count} onPageChange={paginate} onPageSizeChange={s=>{resize(s);paginate(0);}}/></footer></>}</TabsContent>
    <TabsContent value="preview" className="min-h-0 flex-1 overflow-auto"><Preview/></TabsContent>
    <Sheet open={!!messageRow} onOpenChange={v=>{if(!v)showMessage(null);}}>{messageRow&&<ReceivedMessage analyzer={selected} row={messageRow} restoreFocus={e=>{e.preventDefault();(messageButton.current?.isConnected?messageButton.current:pageMenu.current)?.focus();}}/>}</Sheet>
    <Sheet open={guideOpen} onOpenChange={setGuideOpen}><SheetContent onCloseAutoFocus={e=>{e.preventDefault();pageMenu.current?.focus();}} aria-describedby={undefined} className="w-full sm:max-w-xl"><SheetHeader><SheetTitle>{guideLabel}</SheetTitle></SheetHeader>
      <p className="whitespace-pre-line leading-relaxed">{{fr:french,pt:portuguese}[locale] || english}</p></SheetContent></Sheet>
    <Sheet open={!!sheet} onOpenChange={v=>{if(!v)open(null);}}>{sheet&&<Settings initial={sheet} finish={id=>{open(null);if(id){selectInstrument(id);reload(i=>i+1);}}}/>}</Sheet></Tabs>;
}
window.openldr.ready.then(()=>createRoot(document.getElementById("analyzer")).render(<App/>));
