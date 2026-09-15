use std::collections::{HashMap, VecDeque};
use std::fs::{self, File};
use std::io::{BufReader, BufWriter};
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::{INVERSE_MOVE, State, apply_move, replay};

const FORMAT: &str = "acc-target-table-v2";
const MOVE_SPEC: &str = "ac-r2-v1";
const NONE: u32 = u32::MAX;

#[derive(Clone, Debug, Deserialize, Serialize)]
struct Entry {
    r0: u32,
    r1: u32,
    parent: u32,
    movement: u8,
    distance: u8,
    optimal_move_mask: u16,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
struct PackedWord {
    len: u16,
    bytes: Box<[u8]>,
}

impl PackedWord {
    fn new(word: &[i8]) -> Self {
        assert!(word.len() <= u16::MAX as usize);
        let mut bytes = vec![0u8; word.len().div_ceil(4)];
        for (index, &letter) in word.iter().enumerate() {
            let code = match letter {
                1 => 0,
                -1 => 1,
                2 => 2,
                -2 => 3,
                _ => panic!("invalid target-table letter: {letter}"),
            };
            bytes[index / 4] |= code << (2 * (index % 4));
        }
        Self {
            len: word.len() as u16,
            bytes: bytes.into_boxed_slice(),
        }
    }

    fn letter(&self, index: usize) -> i8 {
        match (self.bytes[index / 4] >> (2 * (index % 4))) & 3 {
            0 => 1,
            1 => -1,
            2 => 2,
            3 => -2,
            _ => unreachable!(),
        }
    }

    fn unpack(&self) -> Vec<i8> {
        (0..self.len as usize)
            .map(|index| self.letter(index))
            .collect()
    }

    fn matches(&self, word: &[i8]) -> bool {
        self.len as usize == word.len()
            && word
                .iter()
                .enumerate()
                .all(|(index, &letter)| self.letter(index) == letter)
    }
}

#[derive(Clone, Copy, Debug)]
struct IndexEntry {
    hash: u64,
    entry: u32,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct TargetTable {
    format: String,
    move_spec_version: String,
    depth: u8,
    max_word_length: usize,
    complete_depth_ball: bool,
    words: Vec<PackedWord>,
    entries: Vec<Entry>,
    layer_counts: Vec<u64>,
    layer_max_word_lengths: Vec<usize>,
    layer_max_total_lengths: Vec<usize>,
    length_pruned_edges_by_source_layer: Vec<u64>,
    #[serde(skip)]
    index: Vec<IndexEntry>,
}

#[derive(Clone, Debug, Serialize)]
pub struct TargetTableStats {
    pub format: String,
    pub move_spec_version: String,
    pub depth: u8,
    pub max_word_length: usize,
    pub complete_depth_ball: bool,
    pub states: usize,
    pub unique_words: usize,
    pub layer_counts: Vec<u64>,
    pub layer_max_word_lengths: Vec<usize>,
    pub layer_max_total_lengths: Vec<usize>,
    pub length_pruned_edges_by_source_layer: Vec<u64>,
    pub states_touching_boundary: usize,
    pub packed_letter_bytes: usize,
    pub entries_with_multiple_optimal_moves: usize,
    pub shortest_scope: String,
}

#[derive(Clone)]
struct BuildNode {
    state: State,
    parent: u32,
    movement: u8,
    distance: u8,
    optimal_move_mask: u16,
}

#[derive(Default)]
struct StateIndex {
    primary: HashMap<u64, u32>,
    collisions: HashMap<u64, Vec<u32>>,
}

impl StateIndex {
    fn find(&self, nodes: &[BuildNode], state: &State) -> Option<u32> {
        let hash = state_hash(state);
        let first = *self.primary.get(&hash)?;
        if nodes[first as usize].state == *state {
            return Some(first);
        }
        self.collisions.get(&hash).and_then(|entries| {
            entries
                .iter()
                .copied()
                .find(|&entry| nodes[entry as usize].state == *state)
        })
    }

    fn insert(&mut self, nodes: &[BuildNode], entry: u32) {
        let hash = state_hash(&nodes[entry as usize].state);
        match self.primary.entry(hash) {
            std::collections::hash_map::Entry::Vacant(slot) => {
                slot.insert(entry);
            }
            std::collections::hash_map::Entry::Occupied(_) => {
                self.collisions.entry(hash).or_default().push(entry);
            }
        }
    }
}

#[derive(Default)]
struct WordIndex {
    primary: HashMap<u64, u32>,
    collisions: HashMap<u64, Vec<u32>>,
}

fn word_hash(word: &[i8]) -> u64 {
    let mut hash = 0xcbf29ce484222325u64;
    for byte in (word.len() as u64).to_le_bytes() {
        hash = (hash ^ byte as u64).wrapping_mul(0x100000001b3);
    }
    for &letter in word {
        hash = (hash ^ (letter as u8) as u64).wrapping_mul(0x100000001b3);
    }
    hash
}

impl WordIndex {
    fn intern(&mut self, words: &mut Vec<PackedWord>, word: &[i8]) -> u32 {
        let hash = word_hash(word);
        if let Some(&first) = self.primary.get(&hash) {
            if words[first as usize].matches(word) {
                return first;
            }
            if let Some(entry) = self.collisions.get(&hash).and_then(|entries| {
                entries
                    .iter()
                    .copied()
                    .find(|&entry| words[entry as usize].matches(word))
            }) {
                return entry;
            }
            let entry = words.len() as u32;
            words.push(PackedWord::new(word));
            self.collisions.entry(hash).or_default().push(entry);
            return entry;
        }
        let entry = words.len() as u32;
        words.push(PackedWord::new(word));
        self.primary.insert(hash, entry);
        entry
    }
}

fn state_hash(state: &State) -> u64 {
    // Stable FNV-1a over the ordered split and signed letters. Full state
    // comparison below remains authoritative on collisions.
    let mut hash = 0xcbf29ce484222325u64;
    for byte in (state.r0().len() as u64).to_le_bytes() {
        hash = (hash ^ byte as u64).wrapping_mul(0x100000001b3);
    }
    for letter in state.r0().iter().chain(state.r1()) {
        hash = (hash ^ (*letter as u8) as u64).wrapping_mul(0x100000001b3);
    }
    hash
}

impl TargetTable {
    /// Conservative maximum individual-relator length for every state at
    /// distance at most `depth` from ([x], [y]) under ac-r2-v1.
    pub fn complete_max_word_length(depth: u8) -> usize {
        let mut frontier = vec![(1usize, 1usize)];
        for _ in 0..depth {
            let mut next = Vec::with_capacity(frontier.len() * 5);
            for &(a, b) in &frontier {
                next.extend([
                    (a, b),
                    (a.saturating_add(b), b),
                    (a, a.saturating_add(b)),
                    (a.saturating_add(2), b),
                    (a, b.saturating_add(2)),
                ]);
            }
            next.sort_unstable();
            next.dedup();
            // All transitions are monotone, so dominated pairs cannot
            // produce a larger bound at a later depth.
            frontier = next
                .iter()
                .copied()
                .filter(|&(a, b)| {
                    !next
                        .iter()
                        .any(|&(c, d)| (c >= a && d >= b) && (c > a || d > b))
                })
                .collect();
        }
        frontier.iter().map(|&(a, b)| a.max(b)).max().unwrap_or(1)
    }

    pub fn build(depth: u8, max_word_length: usize) -> Self {
        Self::build_with_scope(depth, max_word_length, false)
    }

    pub fn build_complete(depth: u8) -> Self {
        Self::build_with_scope(depth, Self::complete_max_word_length(depth), true)
    }

    fn build_with_scope(depth: u8, max_word_length: usize, complete_depth_ball: bool) -> Self {
        let target = State::new(&[1], &[2]);
        let mut nodes = vec![BuildNode {
            state: target.clone(),
            parent: NONE,
            movement: u8::MAX,
            distance: 0,
            optimal_move_mask: 0,
        }];
        let mut seen = StateIndex::default();
        seen.primary.insert(state_hash(&target), 0);
        let mut queue = VecDeque::from([0u32]);
        let mut length_pruned_edges_by_source_layer = vec![0u64; depth as usize];
        while let Some(parent) = queue.pop_front() {
            let node = &nodes[parent as usize];
            if node.distance == depth {
                continue;
            }
            let state = node.state.clone();
            let source_distance = node.distance;
            let next_distance = source_distance + 1;
            for movement in 0..14u8 {
                let next = apply_move(&state, movement);
                if next.max_word_len() > max_word_length {
                    length_pruned_edges_by_source_layer[source_distance as usize] += 1;
                    continue;
                }
                if next == state || seen.find(&nodes, &next).is_some() {
                    continue;
                }
                let index = nodes.len() as u32;
                nodes.push(BuildNode {
                    state: next,
                    parent,
                    movement: INVERSE_MOVE[movement as usize],
                    distance: next_distance,
                    optimal_move_mask: 0,
                });
                seen.insert(&nodes, index);
                queue.push_back(index);
            }
        }

        for entry in 1..nodes.len() {
            let state = nodes[entry].state.clone();
            let distance = nodes[entry].distance;
            let mut optimal_move_mask = 0u16;
            for movement in 0..14u8 {
                let next = apply_move(&state, movement);
                if seen
                    .find(&nodes, &next)
                    .is_some_and(|id| nodes[id as usize].distance + 1 == distance)
                {
                    optimal_move_mask |= 1 << movement;
                }
            }
            nodes[entry].optimal_move_mask = optimal_move_mask;
        }
        drop(seen);

        let mut words = Vec::<PackedWord>::new();
        let mut word_ids = WordIndex::default();
        let mut entries = Vec::with_capacity(nodes.len());
        let mut layer_counts = vec![0u64; depth as usize + 1];
        let mut layer_max_word_lengths = vec![0usize; depth as usize + 1];
        let mut layer_max_total_lengths = vec![0usize; depth as usize + 1];
        for node in nodes {
            let layer = node.distance as usize;
            layer_counts[layer] += 1;
            layer_max_word_lengths[layer] =
                layer_max_word_lengths[layer].max(node.state.max_word_len());
            layer_max_total_lengths[layer] =
                layer_max_total_lengths[layer].max(node.state.total_len());
            entries.push(Entry {
                r0: word_ids.intern(&mut words, node.state.r0()),
                r1: word_ids.intern(&mut words, node.state.r1()),
                parent: node.parent,
                movement: node.movement,
                distance: node.distance,
                optimal_move_mask: node.optimal_move_mask,
            });
        }
        let mut table = Self {
            format: FORMAT.into(),
            move_spec_version: MOVE_SPEC.into(),
            depth,
            max_word_length,
            complete_depth_ball,
            words,
            entries,
            layer_counts,
            layer_max_word_lengths,
            layer_max_total_lengths,
            length_pruned_edges_by_source_layer,
            index: Vec::new(),
        };
        table.rebuild_index();
        table
    }

    fn rebuild_index(&mut self) {
        self.index = (0..self.entries.len() as u32)
            .map(|entry| IndexEntry {
                hash: state_hash(&self.state(entry)),
                entry,
            })
            .collect();
        self.index
            .sort_unstable_by_key(|item| (item.hash, item.entry));
    }

    fn state(&self, entry: u32) -> State {
        let entry = &self.entries[entry as usize];
        State::new(
            &self.words[entry.r0 as usize].unpack(),
            &self.words[entry.r1 as usize].unpack(),
        )
    }

    fn find(&self, state: &State) -> Option<u32> {
        let hash = state_hash(state);
        let start = self.index.partition_point(|item| item.hash < hash);
        for item in &self.index[start..] {
            if item.hash != hash {
                break;
            }
            let entry = &self.entries[item.entry as usize];
            if self.words[entry.r0 as usize].matches(state.r0())
                && self.words[entry.r1 as usize].matches(state.r1())
            {
                return Some(item.entry);
            }
        }
        None
    }

    pub fn suffix(&self, state: &State) -> Option<Vec<u8>> {
        let mut entry = self.find(state)?;
        let distance = self.entries[entry as usize].distance as usize;
        let mut suffix = Vec::with_capacity(distance);
        while entry != 0 {
            let node = &self.entries[entry as usize];
            suffix.push(node.movement);
            entry = node.parent;
        }
        assert_eq!(
            suffix.len(),
            distance,
            "target-table parent distance mismatch"
        );
        assert_eq!(
            replay(state.clone(), &suffix),
            State::new(&[1], &[2]),
            "target-table suffix replay failed"
        );
        Some(suffix)
    }

    pub fn distance(&self, state: &State) -> Option<u8> {
        self.find(state)
            .map(|id| self.entries[id as usize].distance)
    }

    pub fn optimal_move_mask(&self, state: &State) -> Option<u16> {
        self.find(state)
            .map(|id| self.entries[id as usize].optimal_move_mask)
    }

    pub fn depth(&self) -> u8 {
        self.depth
    }

    pub fn max_word_length(&self) -> usize {
        self.max_word_length
    }

    pub fn is_complete_depth_ball(&self) -> bool {
        self.complete_depth_ball
    }

    pub fn stats(&self) -> TargetTableStats {
        TargetTableStats {
            format: self.format.clone(),
            move_spec_version: self.move_spec_version.clone(),
            depth: self.depth,
            max_word_length: self.max_word_length,
            complete_depth_ball: self.complete_depth_ball,
            states: self.entries.len(),
            unique_words: self.words.len(),
            layer_counts: self.layer_counts.clone(),
            layer_max_word_lengths: self.layer_max_word_lengths.clone(),
            layer_max_total_lengths: self.layer_max_total_lengths.clone(),
            length_pruned_edges_by_source_layer: self.length_pruned_edges_by_source_layer.clone(),
            states_touching_boundary: self
                .entries
                .iter()
                .filter(|entry| {
                    self.words[entry.r0 as usize].len as usize == self.max_word_length
                        || self.words[entry.r1 as usize].len as usize == self.max_word_length
                })
                .count(),
            packed_letter_bytes: self.words.iter().map(|word| word.bytes.len()).sum(),
            entries_with_multiple_optimal_moves: self
                .entries
                .iter()
                .filter(|entry| entry.optimal_move_mask.count_ones() > 1)
                .count(),
            shortest_scope: if self.complete_depth_ball {
                "exact_shortest".into()
            } else {
                "bounded_max_word_length".into()
            },
        }
    }

    fn validate(&self) -> Result<(), String> {
        if self.entries.is_empty()
            || self.words.is_empty()
            || self.layer_counts.len() != self.depth as usize + 1
            || self.layer_max_word_lengths.len() != self.depth as usize + 1
            || self.layer_max_total_lengths.len() != self.depth as usize + 1
            || self.length_pruned_edges_by_source_layer.len() != self.depth as usize
            || self.layer_counts.iter().sum::<u64>() != self.entries.len() as u64
            || (self.complete_depth_ball
                && self.max_word_length != Self::complete_max_word_length(self.depth))
        {
            return Err("invalid target-table dimensions".into());
        }
        for word in &self.words {
            if word.bytes.len() != (word.len as usize).div_ceil(4) {
                return Err("invalid packed word length".into());
            }
        }
        let mut observed_layers = vec![0u64; self.layer_counts.len()];
        let mut observed_max_words = vec![0usize; self.layer_counts.len()];
        let mut observed_max_totals = vec![0usize; self.layer_counts.len()];
        for (index, entry) in self.entries.iter().enumerate() {
            if entry.r0 as usize >= self.words.len()
                || entry.r1 as usize >= self.words.len()
                || entry.distance > self.depth
                || entry.optimal_move_mask >> 14 != 0
            {
                return Err("invalid target-table entry".into());
            }
            let layer = entry.distance as usize;
            observed_layers[layer] += 1;
            let r0_len = self.words[entry.r0 as usize].len as usize;
            let r1_len = self.words[entry.r1 as usize].len as usize;
            observed_max_words[layer] = observed_max_words[layer].max(r0_len.max(r1_len));
            observed_max_totals[layer] = observed_max_totals[layer].max(r0_len + r1_len);
            if index == 0 {
                if entry.parent != NONE
                    || entry.movement != u8::MAX
                    || entry.distance != 0
                    || entry.optimal_move_mask != 0
                {
                    return Err("invalid target-table root metadata".into());
                }
            } else {
                if entry.parent as usize >= index
                    || entry.movement >= 14
                    || self.entries[entry.parent as usize].distance + 1 != entry.distance
                    || entry.optimal_move_mask & (1 << entry.movement) == 0
                {
                    return Err("invalid target-table parent edge".into());
                }
                let state = self.state(index as u32);
                if state.max_word_len() > self.max_word_length
                    || apply_move(&state, entry.movement) != self.state(entry.parent)
                {
                    return Err("target-table parent witness mismatch".into());
                }
            }
        }
        if observed_layers != self.layer_counts
            || observed_max_words != self.layer_max_word_lengths
            || observed_max_totals != self.layer_max_total_lengths
        {
            return Err("target-table layer counts mismatch".into());
        }
        if self.state(0) != State::new(&[1], &[2]) {
            return Err("invalid target-table root state".into());
        }
        Ok(())
    }

    pub fn save(&self, path: &Path) -> Result<(), String> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
        let temporary = path.with_extension("tmp");
        let file = File::create(&temporary).map_err(|error| error.to_string())?;
        let mut encoder =
            zstd::Encoder::new(BufWriter::new(file), 9).map_err(|error| error.to_string())?;
        bincode::serialize_into(&mut encoder, self).map_err(|error| error.to_string())?;
        encoder.finish().map_err(|error| error.to_string())?;
        fs::rename(temporary, path).map_err(|error| error.to_string())
    }

    pub fn load(path: &Path) -> Result<Self, String> {
        let file = File::open(path).map_err(|error| error.to_string())?;
        let decoder =
            zstd::Decoder::new(BufReader::new(file)).map_err(|error| error.to_string())?;
        let mut table: Self =
            bincode::deserialize_from(decoder).map_err(|error| error.to_string())?;
        if table.format != FORMAT || table.move_spec_version != MOVE_SPEC {
            return Err("target-table format or move-spec mismatch".into());
        }
        table.validate()?;
        table.rebuild_index();
        Ok(table)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn build_indexes_confirm_full_values_after_fingerprint_collision() {
        let other = State::new(&[1, 2], &[2]);
        let wanted = State::new(&[1], &[2]);
        let nodes = vec![
            BuildNode {
                state: other,
                parent: NONE,
                movement: u8::MAX,
                distance: 0,
                optimal_move_mask: 0,
            },
            BuildNode {
                state: wanted.clone(),
                parent: NONE,
                movement: u8::MAX,
                distance: 0,
                optimal_move_mask: 0,
            },
        ];
        let hash = state_hash(&wanted);
        let state_index = StateIndex {
            primary: HashMap::from([(hash, 0)]),
            collisions: HashMap::from([(hash, vec![1])]),
        };
        assert_eq!(state_index.find(&nodes, &wanted), Some(1));

        let wanted_word = [1i8];
        let word_hash = word_hash(&wanted_word);
        let mut words = vec![PackedWord::new(&[2]), PackedWord::new(&wanted_word)];
        let mut word_index = WordIndex {
            primary: HashMap::from([(word_hash, 0)]),
            collisions: HashMap::from([(word_hash, vec![1])]),
        };
        assert_eq!(word_index.intern(&mut words, &wanted_word), 1);
        assert_eq!(words.len(), 2);
    }

    #[test]
    fn distances_suffixes_and_optimal_edges_are_exact() {
        let table = TargetTable::build(3, 8);
        assert_eq!(table.distance(&State::new(&[1], &[2])), Some(0));
        for entry in 0..table.entries.len() as u32 {
            let state = table.state(entry);
            let suffix = table.suffix(&state).unwrap();
            assert_eq!(suffix.len(), table.distance(&state).unwrap() as usize);
            if let Some(&movement) = suffix.first() {
                assert_ne!(
                    table.optimal_move_mask(&state).unwrap() & (1 << movement),
                    0
                );
            }
        }
    }

    #[test]
    fn complete_length_bound_tracks_atomic_move_growth() {
        assert_eq!(TargetTable::complete_max_word_length(0), 1);
        assert_eq!(TargetTable::complete_max_word_length(1), 3);
        assert_eq!(TargetTable::complete_max_word_length(7), 47);
        let table = TargetTable::build_complete(3);
        assert!(table.is_complete_depth_ball());
        assert_eq!(table.stats().shortest_scope, "exact_shortest");
    }

    #[test]
    fn saved_table_round_trips() {
        let path = std::env::temp_dir().join(format!(
            "acc-target-table-{}-{}.bin.zst",
            std::process::id(),
            std::thread::current().name().unwrap_or("test")
        ));
        let table = TargetTable::build(2, 8);
        table.save(&path).unwrap();
        let loaded = TargetTable::load(&path).unwrap();
        assert_eq!(loaded.stats().states, table.stats().states);
        for entry in 0..table.entries.len() as u32 {
            let state = table.state(entry);
            assert_eq!(loaded.suffix(&state), table.suffix(&state));
        }
        std::fs::remove_file(path).unwrap();
    }
}
