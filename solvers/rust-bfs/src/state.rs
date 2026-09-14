use serde::{Deserialize, Serialize};

pub const INVERSE_MOVE: [u8; 14] = [0, 1, 3, 2, 5, 4, 7, 6, 9, 8, 11, 10, 13, 12];

#[derive(Clone, Debug, Deserialize, Eq, Hash, Ord, PartialEq, PartialOrd, Serialize)]
pub struct State {
    letters: Box<[i8]>,
    split: u32,
}

impl State {
    pub fn new(r0: &[i8], r1: &[i8]) -> Self {
        let mut letters = Vec::with_capacity(r0.len() + r1.len());
        letters.extend_from_slice(r0);
        letters.extend_from_slice(r1);
        Self {
            letters: letters.into_boxed_slice(),
            split: r0.len() as u32,
        }
    }
    pub fn r0(&self) -> &[i8] {
        &self.letters[..self.split as usize]
    }
    pub fn r1(&self) -> &[i8] {
        &self.letters[self.split as usize..]
    }
    pub fn total_len(&self) -> usize {
        self.letters.len()
    }
    pub fn max_word_len(&self) -> usize {
        self.r0().len().max(self.r1().len())
    }
    pub fn exponent_sums(&self) -> [[i16; 2]; 2] {
        let sum = |w: &[i8]| {
            let mut s = [0i16; 2];
            for &x in w {
                s[x.unsigned_abs() as usize - 1] += x.signum() as i16;
            }
            s
        };
        [sum(self.r0()), sum(self.r1())]
    }
}

pub fn invert(word: &[i8]) -> Vec<i8> {
    word.iter().rev().map(|letter| -*letter).collect()
}

pub fn reduce_parts(parts: &[&[i8]]) -> Vec<i8> {
    let mut out = Vec::with_capacity(parts.iter().map(|p| p.len()).sum());
    for &letter in parts.iter().flat_map(|p| p.iter()) {
        if out.last().copied() == Some(-letter) {
            out.pop();
        } else {
            out.push(letter);
        }
    }
    out
}

pub fn apply_move(state: &State, movement: u8) -> State {
    let (r0, r1) = (state.r0(), state.r1());
    match movement {
        0 => State::new(&invert(r0), r1),
        1 => State::new(r0, &invert(r1)),
        2 => State::new(&reduce_parts(&[r0, r1]), r1),
        3 => State::new(&reduce_parts(&[r0, &invert(r1)]), r1),
        4 => State::new(r0, &reduce_parts(&[r1, r0])),
        5 => State::new(r0, &reduce_parts(&[r1, &invert(r0)])),
        6..=9 => {
            let g = [1, -1, 2, -2][(movement - 6) as usize];
            State::new(&reduce_parts(&[&[g], r0, &[-g]]), r1)
        }
        10..=13 => {
            let g = [1, -1, 2, -2][(movement - 10) as usize];
            State::new(r0, &reduce_parts(&[&[g], r1, &[-g]]))
        }
        _ => panic!("bad move id: {movement}"),
    }
}

pub fn replay(mut state: State, path: &[u8]) -> State {
    for &m in path {
        state = apply_move(&state, m);
    }
    state
}

fn canonical_word(word: &[i8]) -> Vec<i8> {
    let mut w = word.to_vec();
    while w.len() >= 2 && w[0] == -w[w.len() - 1] {
        w.remove(0);
        w.pop();
    }
    if w.is_empty() {
        return w;
    }
    let inv = invert(&w);
    let mut best: Option<Vec<i8>> = None;
    for base in [&w, &inv] {
        for i in 0..base.len() {
            let candidate: Vec<_> = base[i..].iter().chain(&base[..i]).copied().collect();
            if best.as_ref().is_none_or(|b| candidate < *b) {
                best = Some(candidate);
            }
        }
    }
    best.unwrap()
}

pub fn canonical_state(state: &State) -> State {
    let mut words = [canonical_word(state.r0()), canonical_word(state.r1())];
    words.sort_by(|a, b| (a.len(), a).cmp(&(b.len(), b)));
    State::new(&words[0], &words[1])
}

pub fn inverse_path(path: &[u8]) -> Vec<u8> {
    path.iter()
        .rev()
        .map(|&m| INVERSE_MOVE[m as usize])
        .collect()
}
