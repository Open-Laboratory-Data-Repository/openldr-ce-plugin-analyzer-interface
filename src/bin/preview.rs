use std::io::{self, Read};
fn main() -> Result<(), String> {
    let mut message = String::new();
    io::stdin()
        .take(analyzer_interface::LIMIT as u64 + 1)
        .read_to_string(&mut message)
        .map_err(|e| e.to_string())?;
    println!(
        "{}",
        serde_json::to_string_pretty(&analyzer_interface::preview(&message)?).unwrap()
    );
    Ok(())
}
