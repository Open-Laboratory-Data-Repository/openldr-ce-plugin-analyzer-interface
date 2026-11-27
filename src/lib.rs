#[cfg(target_arch = "wasm32")]
mod connection;
use serde_json::{json, Value};

pub const LIMIT: usize = 65536;

fn required<'a>(fields: &[&'a str], index: usize, name: &str) -> Result<&'a str, String> {
    fields
        .get(index)
        .copied()
        .filter(|v| !v.trim().is_empty())
        .ok_or_else(|| format!("Missing {name}."))
}

pub fn preview(message: &str) -> Result<Value, String> {
    if message.len() > LIMIT {
        return Err("Message exceeds 64 KiB.".into());
    }
    if message
        .bytes()
        .any(|b| b.is_ascii_control() && !matches!(b, b'\r' | b'\n'))
    {
        return Err("Unexpected control character.".into());
    }
    let normalized = message.replace("\r\n", "\n").replace('\r', "\n");
    let mut lines = normalized.trim_end_matches('\n').lines();
    let header: Vec<_> = lines.next().unwrap_or("").split('|').collect();
    if header.first() != Some(&"MSH")
        || header.get(1) != Some(&r"^~\&")
        || !matches!(header.get(8), Some(&"ORU^R01" | &"ORU^R01^ORU_R01"))
        || header.get(11) != Some(&"2.5.1")
    {
        return Err("Expected one HL7 2.5.1 ORU R01 message with standard separators.".into());
    }
    let sender = required(&header, 2, "sending application")?;
    let control = required(&header, 9, "message control ID")?;
    let order: Vec<_> = lines.next().unwrap_or("").split('|').collect();
    if order.first() != Some(&"OBR") {
        return Err("Expected OBR immediately after MSH.".into());
    }
    let accession = required(&order, 3, "filler order number")?;
    let assay = required(&order, 4, "order test")?;
    let mut observations = Vec::new();
    for (i, line) in lines.enumerate() {
        let fields: Vec<_> = line.split('|').collect();
        if fields.first() != Some(&"OBX") {
            return Err(format!("Expected OBX on line {}.", i + 3));
        }
        let kind = required(&fields, 2, "OBX-2 value type")?;
        let id = required(&fields, 3, "OBX-3 observation identifier")?;
        let value = required(&fields, 5, "OBX-5 observation value")?;
        let status = required(&fields, 11, "OBX-11 instrument status")?;
        if value.contains(['~', '^', '\\', '&']) {
            return Err("Expected a single unescaped value.".into());
        }
        match kind {
            "NM" => {
                let digits = value.strip_prefix(['+', '-']).unwrap_or(value);
                if !digits.bytes().all(|b| b.is_ascii_digit() || b == b'.')
                    || !value.parse::<f64>().is_ok_and(f64::is_finite)
                {
                    return Err("Invalid numeric observation.".into());
                }
            }
            "ST" => (),
            _ => return Err("Only NM and ST observation values are supported.".into()),
        }
        observations.push(json!({"identifier":id,"type":kind,"subId":fields[4],"value":value,"unit":fields[6],"status":status}));
    }
    if observations.is_empty() {
        return Err("Expected at least one observation.".into());
    }
    Ok(
        json!({"sender":sender,"messageId":control,"order":accession,"test":assay,"observations":observations}),
    )
}

#[cfg(target_arch = "wasm32")]
mod plugin {
    use super::*;
    use extism_pdk::*;
    #[plugin_fn]
    pub fn health_check(_: Vec<u8>) -> FnResult<String> {
        Ok(json!({"ok":true}).to_string())
    }
    #[plugin_fn]
    pub fn preview_result(input: Vec<u8>) -> FnResult<String> {
        let request: Value = serde_json::from_slice(&input).unwrap_or(Value::Null);
        let result = request["message"]
            .as_str()
            .ok_or_else(|| "Expected a message string.".to_owned())
            .and_then(preview);
        Ok(result
            .unwrap_or_else(|error| json!({"error":error}))
            .to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const DEMO: &str = include_str!("../fixtures/synthetic.hl7");
    #[test]
    fn preserves_source_fields_and_precision() {
        for sep in ["\r", "\n", "\r\n"] {
            let p = preview(&DEMO.replace('\n', sep)).unwrap();
            assert_eq!(p["order"], "SAMPLE-007");
            assert_eq!(p["observations"][0]["value"], "12.40");
            assert_eq!(p["observations"][1]["value"], "demo signal");
            assert_eq!(p["observations"][0]["status"], "F");
        }
    }
    #[test]
    fn refuses_whole_message_on_bad_structure_or_value() {
        for bad in [
            DEMO.repeat(2),
            DEMO.replace("2.5.1", "2.3"),
            DEMO.replace("12.40", "1e3"),
            DEMO.replace("demo signal", "x~y"),
            DEMO.replace("ST|", "TX|"),
            DEMO.replace("||||||F", "||||||"),
            DEMO.replace("OBX|2", "NTE|2"),
            "x".repeat(LIMIT + 1),
        ] {
            assert!(preview(&bad).is_err());
        }
    }
}
