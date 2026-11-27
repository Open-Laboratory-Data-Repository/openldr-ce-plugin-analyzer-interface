use extism_pdk::*;
use openldr_plugin_sdk::host::{db_select, db_write};
use serde_json::{json, Value};
use std::net::IpAddr;

type Answer = Result<Value, String>;
fn read(q: Value) -> Answer {
    db_select(&q).map_err(|e| e.to_string())
}
fn one(table: &str, id: &str) -> Answer {
    Ok(
        read(json!({"table":table,"where":[{"column":"id","op":"eq","value":id}],"limit":1}))?
            ["rows"][0]
            .clone(),
    )
}
fn write(step: Value) -> Answer {
    db_write(&json!({"steps":[step]})).map_err(|e| e.to_string())
}
fn string<'a>(v: &'a Value, k: &str, max: usize) -> Result<&'a str, String> {
    v[k].as_str()
        .filter(|s| s.len() <= max && !s.chars().any(char::is_control))
        .ok_or_else(|| format!("Invalid {k}."))
}
fn replace(table: &str, id: &str, old: &Value, fields: Value) -> Answer {
    if old.is_null() {
        let mut values = fields;
        values["id"] = json!(id);
        write(json!({"op":"insert","table":table,"values":values}))
    } else {
        write(
            json!({"op":"update","table":table,"key":{"id":id},"where":[{"column":"revision","op":"eq","value":old["revision"]}],"expect":1,"set":fields}),
        )
    }
}
fn default_config() -> Value {
    json!({"enabled":false,"mode":"listen","ip":"127.0.0.1","port":2575})
}
fn run(op: &str, v: Value) -> Answer {
    let analyzer = v
        .get("analyzer")
        .map(|_| string(&v, "analyzer", 64))
        .transpose()?
        .unwrap_or("main");
    if analyzer.is_empty()
        || !analyzer
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
    {
        return Err("Use letters, numbers, hyphens or underscores for the analyzer ID.".into());
    }
    // Legacy messages and events have no analyzer column value.
    let scope = if analyzer == "main" {
        json!({"column":"analyzer","op":"is_null","value":true})
    } else {
        json!({"column":"analyzer","op":"eq","value":analyzer})
    };
    match op {
        "analyzers" => {
            let offset = v["offset"].as_u64().unwrap_or(0);
            let limit = v["limit"].as_u64().unwrap_or(10).clamp(1, 100);
            let virtual_main = one("connection", "main")?.is_null();
            let first = virtual_main && offset == 0;
            let mut page = read(
                json!({"table":"connection","orderBy":[{"column":"id"}],"limit":limit,"offset":offset.saturating_sub(u64::from(virtual_main)),"count":true}),
            )?;
            if virtual_main {
                page["count"] = json!(page["count"].as_u64().unwrap_or(0) + 1);
                if first {
                    if let Some(rows) = page["rows"].as_array_mut() {
                        rows.insert(
                            0,
                            json!({"id":"main","revision":0,"config":default_config()}),
                        );
                        rows.truncate(limit as usize);
                    }
                }
            }
            Ok(page)
        }
        "connection_get" => {
            let row = one("connection", analyzer)?;
            if row.is_null() && analyzer != "main" {
                return Err("Unknown analyzer.".into());
            }
            let config = if row.is_null() {
                default_config()
            } else {
                row["config"].clone()
            };
            Ok(
                json!({"config":config,"revision":row["revision"].as_i64().unwrap_or(0),"runtime":one("runtime",analyzer)?}),
            )
        }
        "connection_save" => {
            let old = one("connection", analyzer)?;
            let revision = old["revision"].as_i64().unwrap_or(0);
            if v["revision"] != revision {
                return Err("Settings changed. Reopen the connection.".into());
            }
            let ip = string(&v, "ip", 45)?
                .parse::<IpAddr>()
                .map_err(|_| "Enter an IPv4 or IPv6 address.")?;
            let mode = string(&v, "mode", 10)?;
            if !matches!(mode, "connect" | "listen") || (mode == "connect" && ip.is_unspecified()) {
                return Err("Choose a valid connection mode and address.".into());
            }
            let port = v["port"]
                .as_u64()
                .filter(|p| (1..=65535).contains(p))
                .ok_or("Port must be between 1 and 65535.")?;
            let enabled = v["enabled"]
                .as_bool()
                .ok_or("Choose enabled or disabled.")?;
            let mut config = json!({"ip":ip.to_string(),"port":port,"mode":mode,"enabled":enabled});
            for field in ["name", "sender"] {
                if v.get(field).is_some() {
                    config[field] = json!(string(&v, field, 120)?.trim());
                } else if let Some(value) = old["config"].get(field) {
                    config[field] = value.clone();
                }
                if analyzer != "main" && config[field].as_str().unwrap_or("").is_empty() {
                    return Err(format!("Enter the analyzer {field}."));
                }
            }
            replace(
                "connection",
                analyzer,
                &old,
                json!({"config":config,"revision":revision+1}),
            )?;
            Ok(json!({"revision":revision+1}))
        }
        "activity" => {
            let mut page = read(
                json!({"table":"events","where":[scope],"count":true,"orderBy":[{"column":"created_at","direction":"desc"},{"column":"id"}],"limit":v["limit"].as_u64().unwrap_or(10).clamp(1,100),"offset":v["offset"].as_u64().unwrap_or(0)}),
            )?;
            if let Some(rows) = page["rows"].as_array_mut().filter(|rows| !rows.is_empty()) {
                let ids: Vec<_> = rows.iter().map(|r| &r["id"]).collect();
                let available = read(
                    json!({"table":"messages","columns":["id"],"where":[{"column":"id","op":"in","values":ids}],"limit":ids.len()}),
                )?;
                for row in rows {
                    row["hasMessage"] = json!(available["rows"]
                        .as_array()
                        .is_some_and(|items| items.iter().any(|r| r["id"] == row["id"])));
                }
            }
            Ok(page)
        }
        "received_message" => {
            let found = read(
                json!({"table":"messages","columns":["body"],"where":[scope,{"column":"id","op":"eq","value":string(&v,"id",40)?}],"limit":1}),
            )?;
            let body = found["rows"][0]["body"]
                .as_str()
                .ok_or("Message unavailable.")?;
            Ok(json!({"message":body}))
        }
        "heartbeat" => {
            let state = string(&v, "state", 80)?;
            let rev = v["revision"].as_u64().ok_or("Invalid revision.")?;
            replace(
                "runtime",
                analyzer,
                &one("runtime", analyzer)?,
                json!({"state":state,"stamp":string(&v,"stamp",40)?,"revision":rev}),
            )
        }
        "record_event" => {
            let id = string(&v, "id", 40)?;
            let event = string(&v, "event", 80)?;
            let mut steps = vec![
                json!({"op":"insert","table":"events","values":{"id":id,"event":event,"peer":string(&v,"peer",100)?,"detail":string(&v,"detail",200)?}}),
            ];
            if analyzer != "main" {
                steps[0]["values"]["analyzer"] = json!(analyzer);
            }
            if let Some(body) = v.get("message") {
                let message = body
                    .as_str()
                    .filter(|s| !s.is_empty() && s.len() <= crate::LIMIT && !s.contains('\0'))
                    .ok_or("Invalid message body.")?;
                let facility = string(&v, "facility", 200)?;
                if facility.is_empty() {
                    return Err("Missing receiver facility.".into());
                }
                steps.push(json!({"op":"insert","table":"messages","values":{"id":id,"facility":facility,"body":message}}));
                if analyzer != "main" {
                    steps[1]["values"]["analyzer"] = json!(analyzer);
                }
            }
            db_write(&json!({"steps":steps})).map_err(|e| e.to_string())
        }
        _ => Err("Unknown action.".into()),
    }
}
macro_rules! endpoint { ($name:ident)=>{#[plugin_fn] pub fn $name(bytes:Vec<u8>)->FnResult<String>{
    Ok(serde_json::from_slice(&bytes).map_err(|_|"Invalid input.".to_string()).and_then(|v|run(stringify!($name),v)).unwrap_or_else(|error|json!({"error":error})).to_string())
}};}
endpoint!(connection_get);
endpoint!(connection_save);
endpoint!(activity);
endpoint!(heartbeat);
endpoint!(record_event);
endpoint!(received_message);

endpoint!(analyzers);
