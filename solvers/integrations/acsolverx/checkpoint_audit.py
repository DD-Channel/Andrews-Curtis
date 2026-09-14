"""Read ACSolverX checkpoint solve statistics without changing upstream."""

import argparse
import json
from pathlib import Path
import sys

import jax.numpy as jnp
import numpy as np
import orbax.checkpoint as ocp


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--upstream", required=True)
    parser.add_argument("--checkpoint", default="610model")
    parser.add_argument("--step", type=int, default=-1,
                        help="checkpoint step; -1 selects latest")
    parser.add_argument("--rows", type=int, default=157217,
                        help="stored solve_data row count")
    parser.add_argument("--path-width", type=int, default=96)
    parser.add_argument("--output", required=True)
    args = parser.parse_args(argv)

    upstream = Path(args.upstream).resolve()
    sys.path.insert(0, str(upstream))
    manager = ocp.CheckpointManager(
        (upstream / "ppo_checkpoints" / args.checkpoint).resolve(),
        item_names=("params", "solve_data", "config"))
    step = manager.latest_step() if args.step < 0 else args.step
    dummy = {
        "solved_idx": jnp.zeros(args.rows, dtype=jnp.bool_),
        "path_lengths": jnp.zeros(args.rows, dtype=jnp.int32),
        "best_paths": jnp.zeros((args.rows, args.path_width), dtype=jnp.int32),
    }
    restored = manager.restore(
        step,
        args=ocp.args.Composite(
            solve_data=ocp.args.StandardRestore(dummy),
            config=ocp.args.JsonRestore({})))
    solved = np.asarray(restored.solve_data["solved_idx"])
    lengths = np.asarray(restored.solve_data["path_lengths"])

    def region(end):
        mask = solved[:end]
        selected = lengths[:end][mask]
        return {
            "rows": min(end, len(solved)),
            "solved": int(mask.sum()),
            "path_length_min": int(selected.min()) if len(selected) else None,
            "path_length_median": float(np.median(selected)) if len(selected) else None,
            "path_length_max": int(selected.max()) if len(selected) else None,
        }

    result = {
        "checkpoint": args.checkpoint,
        "step": step,
        "stored_rows": len(solved),
        "stored_path_width": int(restored.solve_data["best_paths"].shape[1]),
        "config": restored.config,
        "regions": {
            "first_634_ms_prefix": region(634),
            "first_1190_rows": region(1190),
            "all_stored_rows": region(len(solved)),
        },
    }
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("w", encoding="utf-8") as target:
        json.dump(result, target, indent=2, sort_keys=True)
        target.write("\n")


if __name__ == "__main__":
    main()
