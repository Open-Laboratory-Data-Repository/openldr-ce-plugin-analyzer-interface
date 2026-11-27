export async function invoke(plugin, entrypoint, input) {
  const origin = new URL(process.env.OPENLDR_URL || "http://127.0.0.1:3000");
  if (origin.protocol !== "https:" && !(origin.protocol === "http:" && ["localhost","127.0.0.1","[::1]"].includes(origin.hostname))) {
    throw Error("Use HTTPS for a remote broker.");
  }
  const res = await fetch(new URL("/api/plugins/" + plugin + "/broker", origin), {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
    headers: {"content-type":"application/json", ...(process.env.ANALYZER_TOKEN && {authorization:"Bearer " + process.env.ANALYZER_TOKEN})},
    body: JSON.stringify({op:{kind:"invoke",entrypoint,input}})
  });
  const body = await res.json();
  if (!res.ok || !body.ok || body.data?.error) {
    throw Error(body.data?.error?.message || body.data?.error || body.error?.message || "Broker refused " + entrypoint);
  }
  return body.data;
}
export const bench = (name, input) => invoke("lab-bench", name, input);
