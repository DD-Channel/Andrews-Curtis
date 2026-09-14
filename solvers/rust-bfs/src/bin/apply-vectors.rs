use std::io::{self, BufRead, BufWriter, Write};

use acc_bfs::{State, apply_move};
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
struct Input {
    state: [Vec<i8>; 2],
    movement: u8,
}

#[derive(Serialize)]
struct Output<'a> {
    state: [&'a [i8]; 2],
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let stdin = io::stdin();
    let mut stdout = BufWriter::new(io::stdout().lock());
    for line in stdin.lock().lines() {
        let input: Input = serde_json::from_str(&line?)?;
        if input.movement >= 14 {
            return Err(format!("bad move id: {}", input.movement).into());
        }
        let state = State::new(&input.state[0], &input.state[1]);
        let next = apply_move(&state, input.movement);
        serde_json::to_writer(
            &mut stdout,
            &Output {
                state: [next.r0(), next.r1()],
            },
        )?;
        writeln!(stdout)?;
    }
    Ok(())
}
