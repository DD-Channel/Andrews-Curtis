import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { MOVES, exponentSums, isTarget, totalLength, type Presentation } from "../domain/ac";
import { exportSubmission, parseSubmission } from "../domain/submission";
import { loadData, type PreparedSolution } from "../data/runtime";
import { saveWorkspace } from "../workspace/db";
import { addMove, createWorkspace, movesTo, pathTo, type Workspace } from "../workspace/model";

const MOVE_LABELS = { inversion: "反演", multiplication: "乘法", conjugation: "共轭" };
const MOVE_TYPES: Array<keyof typeof MOVE_LABELS> = [
  "inversion",
  "inversion",
  "multiplication",
  "multiplication",
  "multiplication",
  "multiplication",
  ...Array(8).fill("conjugation"),
];
const word = (w: number[]) =>
  w.length ? w.map((x) => `${Math.abs(x) === 1 ? "x" : "y"}${x < 0 ? "⁻¹" : ""}`).join(" ") : "1";

function download(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}
function WordView({ state }: { state: Presentation }) {
  return (
    <div className="relators">
      {state.map((relator, i) => (
        <div key={i}>
          <span>
            r<sub>{i}</sub>
          </span>
          <code>{word(relator)}</code>
        </div>
      ))}
    </div>
  );
}
function Ring({ letters, label }: { letters: number[]; label: string }) {
  const n = Math.max(letters.length, 1);
  return (
    <div className="ring">
      <b>{label}</b>
      <svg viewBox="0 0 180 180">
        <circle cx="90" cy="90" r="57" className="track" />
        {letters.map((x, i) => {
          const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
          return (
            <g key={i} transform={`translate(${90 + 57 * Math.cos(a)} ${90 + 57 * Math.sin(a)})`}>
              <circle r="13" className={x < 0 ? "neg" : ""} />
              <text>
                {Math.abs(x) === 1 ? "x" : "y"}
                {x < 0 ? "⁻" : ""}
              </text>
            </g>
          );
        })}
        <path d="M84 20h12l-6 10z" className="cut" />
      </svg>
    </div>
  );
}

export function App() {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadData>> | null>(null);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  const [selected, setSelected] = useState("ac-00001");
  const [ws, setWs] = useState<Workspace | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [future, setFuture] = useState<string[]>([]);
  const [showChecker, setShowChecker] = useState(false);
  const [notice, setNotice] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const importRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    loadData()
      .then(setData)
      .catch((e) => setNotice(String(e)));
  }, []);
  const locallySolved = useMemo(
    () =>
      new Set(data?.solutions.filter((s) => s.verification.ok === true).map((s) => s.challenge_id)),
    [data],
  );
  const challenges = useMemo(
    () =>
      data?.challenges.filter((c) => {
        const matchesKind =
          kind === "all" ||
          (kind === "local" && locallySolved.has(c.challenge_id)) ||
          (kind === "ac" && c.move_spec_version === "ac-r2-v1") ||
          (kind === "sac" && c.move_spec_version === "sac-r8-v1");
        return matchesKind && c.challenge_id.includes(query.trim().toLowerCase());
      }) ?? [],
    [data, query, kind, locallySolved],
  );
  const virtual = useVirtualizer({
    count: challenges.length,
    getScrollElement: () => listRef.current,
    estimateSize: () => 58,
    overscan: 8,
  });
  const challenge = data?.challenges.find((c) => c.challenge_id === selected);
  const initial = challenge && data?.presentations.get(challenge.presentation_id);
  const solutions = data?.solutions.filter((s) => s.challenge_id === selected) ?? [];

  useEffect(() => {
    if (challenge && initial) {
      setWs(createWorkspace(challenge.challenge_id, initial));
      setHistory([]);
      setFuture([]);
    }
  }, [selected, !!data]);
  useEffect(() => {
    if (ws) {
      const timer = setTimeout(
        () => saveWorkspace(ws).catch(() => setNotice("IndexedDB 自动保存失败")),
        250,
      );
      return () => clearTimeout(timer);
    }
  }, [ws]);
  const node = ws?.nodes[ws.selectedId];
  const path = ws ? pathTo(ws) : [];
  const branches = ws ? Object.values(ws.nodes).sort((a, b) => b.depth - a.depth) : [];

  function selectNode(id: string) {
    if (!ws || id === ws.selectedId) return;
    setHistory((x) => [...x, ws.selectedId]);
    setFuture([]);
    setWs({ ...ws, selectedId: id });
  }
  function move(moveId: number) {
    if (!ws || challenge?.move_spec_version !== "ac-r2-v1") return;
    setHistory((x) => [...x, ws.selectedId]);
    setFuture([]);
    setWs(addMove(ws, moveId));
  }
  function undo() {
    if (!ws || !history.length) return;
    const id = history.at(-1)!;
    setFuture((x) => [ws.selectedId, ...x]);
    setHistory((x) => x.slice(0, -1));
    setWs({ ...ws, selectedId: id });
  }
  function redo() {
    if (!ws || !future.length) return;
    const id = future[0];
    setHistory((x) => [...x, ws.selectedId]);
    setFuture((x) => x.slice(1));
    setWs({ ...ws, selectedId: id });
  }
  async function importTxt(file: File) {
    if (!challenge || !initial) return;
    const parsed = parseSubmission(await file.text());
    if (!parsed.ok) return setNotice(`第 ${parsed.lineNumber ?? "?"} 行：${parsed.detail}`);
    const record = parsed.records.find((r) => r.challengeId === challenge.challenge_id);
    if (!record || !Array.isArray(record.moves)) return setNotice("文件中没有当前题目的路径");
    let next = createWorkspace(
      challenge.challenge_id,
      initial,
      `${challenge.challenge_id} / imported`,
    );
    for (const m of record.moves) {
      if (!Number.isInteger(m) || m < 0 || m > 13)
        return setNotice(`第 ${record.lineNumber} 行含无效 move`);
      next = addMove(next, m);
    }
    setWs(next);
    setHistory([]);
    setFuture([]);
    setNotice(`已导入 ${record.moves.length} 步候选分支`);
  }
  function useSolution(solution: PreparedSolution) {
    if (!initial || !Array.isArray(solution.moves)) return;
    let next = createWorkspace(selected, initial, `${selected} / ${solution.file}`);
    for (const m of solution.moves as number[]) next = addMove(next, m);
    setWs(next);
    setHistory([]);
    setFuture([]);
  }
  function validateAndExport() {
    if (!ws || !node) return;
    if (!isTarget(node.state))
      return setNotice(
        `验证失败：E_NOT_TARGET（当前关系子长度 ${node.state[0].length}, ${node.state[1].length}）`,
      );
    download(`${selected}.txt`, exportSubmission(selected, movesTo(ws), ws.name));
    setNotice(`验证通过：已导出 ${movesTo(ws).length} 步`);
  }

  if (!data)
    return (
      <main className="loading">
        正在准备 ACC 工作台…<small>{notice}</small>
      </main>
    );
  return (
    <div className="app">
      <header>
        <div>
          <span className="mark">AC</span>
          <h1>Route Workbench</h1>
        </div>
        <p>探索、分支并验证 Andrews–Curtis 简化路线</p>
        <span className="dataset">
          {data.challenges.length.toLocaleString()} challenges · snapshot{" "}
          {data.meta.snapshot_time ?? "offline"}
        </span>
      </header>
      <aside className="library">
        <div className="section-title">
          题库 <span>{challenges.length.toLocaleString()}</span>
        </div>
        <input
          aria-label="搜索题目"
          placeholder="搜索 challenge ID"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="tabs">
          {[
            ["all", "全部"],
            ["ac", "AC"],
            ["sac", "Stable"],
            ["local", "本地已解"],
          ].map(([key, label]) => (
            <button className={kind === key ? "active" : ""} onClick={() => setKind(key)} key={key}>
              {label}
            </button>
          ))}
        </div>
        <div className="challenge-list" ref={listRef}>
          <div style={{ height: virtual.getTotalSize(), position: "relative" }}>
            {virtual.getVirtualItems().map((item) => {
              const c = challenges[item.index];
              return (
                <button
                  key={c.challenge_id}
                  className={`challenge ${selected === c.challenge_id ? "selected" : ""}`}
                  style={{ transform: `translateY(${item.start}px)` }}
                  onClick={() => setSelected(c.challenge_id)}
                >
                  <b>{c.challenge_id}</b>
                  <span>
                    {c.move_spec_version === "ac-r2-v1" ? "AC" : "Stable AC"} ·{" "}
                    {c.status ?? "状态未刷新"}
                  </span>
                  {locallySolved.has(c.challenge_id) && <em className="local-badge">本地</em>}
                  {c.best_length != null && <em>best {c.best_length}</em>}
                </button>
              );
            })}
          </div>
        </div>
      </aside>
      <main className="route-main">
        {challenge && node && ws && (
          <>
            <section className="problem-head">
              <div>
                <span className="eyebrow">{challenge.move_spec_version}</span>
                <h2>{challenge.challenge_id}</h2>
              </div>
              <div className={`target ${isTarget(node.state) ? "done" : ""}`}>
                {isTarget(node.state) ? "✓ 已达目标" : "目标 (x, y)"}
              </div>
            </section>
            <WordView state={node.state} />
            <div className="metrics">
              <span>
                路径 <b>{node.depth}</b>
              </span>
              <span>
                总长度 <b>{totalLength(node.state)}</b>
              </span>
              <span>
                累计 work <b>{node.work}</b>
              </span>
              <span>
                指数和{" "}
                <b>
                  {exponentSums(node.state[0]).join(",")} / {exponentSums(node.state[1]).join(",")}
                </b>
              </span>
            </div>
            <section className="branches">
              <div className="section-title">
                路线分支 <span>{branches.length} nodes · 倒序</span>
              </div>
              {branches.map((branch) => (
                <button
                  key={branch.id}
                  className={branch.id === ws.selectedId ? "active" : ""}
                  onClick={() => selectNode(branch.id)}
                >
                  <i>{branch.move == null ? "◆" : branch.move}</i>
                  <span>{branch.name || `step ${branch.depth}`}</span>
                  <code>
                    {word(branch.state[0])} ; {word(branch.state[1])}
                  </code>
                  <small>Σ {totalLength(branch.state)}</small>
                </button>
              ))}
            </section>
          </>
        )}
      </main>
      <aside className="tools">
        <section>
          <div className="section-title">原子 Move</div>
          {challenge?.move_spec_version === "ac-r2-v1" ? (
            <div className="moves">
              {MOVES.map((formula, i) => {
                const type = MOVE_TYPES[i];
                return (
                  <button key={i} title={formula} onClick={() => move(i)}>
                    <b>{i}</b>
                    <span className={`move-tag ${type}`}>{MOVE_LABELS[type]}</span>
                    <code>{formula}</code>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="stable-note">Stable AC 第一版为只读，不编辑或验证 257 个 move。</div>
          )}
        </section>
        <section className="route-actions">
          <div className="section-title">路线操作</div>
          <div>
            <button onClick={undo} disabled={!history.length}>
              撤销
            </button>
            <button onClick={redo} disabled={!future.length}>
              重做
            </button>
          </div>
          <button onClick={() => importRef.current?.click()}>导入 TXT</button>
          <input
            hidden
            ref={importRef}
            type="file"
            accept=".txt,text/plain"
            onChange={(e) => e.target.files?.[0] && importTxt(e.target.files[0])}
          />
          <button onClick={() => setShowChecker(true)}>步骤检查器</button>
          <button className="primary" onClick={validateAndExport}>
            验证并导出
          </button>
        </section>
        <section className="known">
          <div className="section-title">
            已知本地路线 <span>{solutions.length}</span>
          </div>
          {solutions.length ? (
            solutions.map((s, i) => (
              <button key={`${s.file}-${i}`} onClick={() => useSolution(s)}>
                <b>{s.file}</b>
                <span>
                  {s.provenance}
                  {s.submission_id ? ` #${s.submission_id}` : ""}
                </span>
              </button>
            ))
          ) : (
            <p>尚无本地解。</p>
          )}
        </section>
      </aside>
      {notice && (
        <div className="notice" onClick={() => setNotice("")}>
          {notice}
        </div>
      )}
      {showChecker && ws && node && (
        <div className="checker">
          <button className="close" onClick={() => setShowChecker(false)}>
            ×
          </button>
          <h3>步骤检查器</h3>
          <p>{selected} · 任意步骤跳转，无自动播放</p>
          <div className="rings">
            <Ring label="r₀" letters={node.state[0]} />
            <Ring label="r₁" letters={node.state[1]} />
          </div>
          <ol>
            {path.map((entry, i) => (
              <li
                key={entry.id}
                className={entry.id === ws.selectedId ? "active" : ""}
                onClick={() => selectNode(entry.id)}
              >
                <b>{i === 0 ? "初态" : `move ${entry.move}`}</b>
                <span>{i === 0 ? "—" : MOVES[entry.move!]}</span>
                <em>Σ {totalLength(entry.state)}</em>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
