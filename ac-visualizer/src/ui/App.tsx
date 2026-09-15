import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { deriveMoveCandidates } from "../application/move-candidates";
import { asPresentation, exponentSums, isTarget, totalLength, type MoveId } from "../domain/ac";
import { exportSubmission, parseSubmission } from "../domain/submission";
import { loadData, type PreparedSolution } from "../data/runtime";
import { saveWorkspace } from "../workspace/db";
import {
  addMove,
  addMoves,
  createWorkspace,
  movesTo,
  pathTo,
  removeStep,
  restoreStep,
  type RouteNode,
  type Workspace,
} from "../workspace/model";
import { PresentationWorkbench } from "./presentation";
import { RouteList } from "./routes";
import { StepChecker } from "./checker";

function download(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}
export function App() {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadData>> | null>(null),
    [query, setQuery] = useState(""),
    [kind, setKind] = useState("all"),
    [selected, setSelected] = useState("ac-00001");
  const [ws, setWs] = useState<Workspace | null>(null),
    [history, setHistory] = useState<string[]>([]),
    [future, setFuture] = useState<RouteNode[]>([]),
    [showChecker, setShowChecker] = useState(false),
    [notice, setNotice] = useState("");
  const [hovered, setHovered] = useState<MoveId | null>(null),
    [libraryCollapsed, setLibraryCollapsed] = useState(false),
    [ringVisible, setRingVisible] = useState(
      () => localStorage.getItem("acc-ring-visible") !== "false",
    );
  const listRef = useRef<HTMLDivElement>(null),
    importRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    loadData()
      .then(setData)
      .catch((e) => setNotice(String(e)));
  }, []);
  useEffect(() => {
    localStorage.setItem("acc-ring-visible", String(ringVisible));
  }, [ringVisible]);
  useEffect(() => {
    const clear = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setHovered(null);
        setShowChecker(false);
      }
    };
    window.addEventListener("keydown", clear);
    return () => window.removeEventListener("keydown", clear);
  }, []);
  const locallySolved = useMemo(
    () =>
      new Set(data?.solutions.filter((s) => s.verification.ok === true).map((s) => s.challenge_id)),
    [data],
  );
  const challenges = useMemo(
    () =>
      data?.challenges.filter(
        (c) =>
          (kind === "all" ||
            (kind === "local" && locallySolved.has(c.challenge_id)) ||
            (kind === "ac" && c.move_spec_version === "ac-r2-v1") ||
            (kind === "sac" && c.move_spec_version === "sac-r8-v1")) &&
          c.challenge_id.includes(query.trim().toLowerCase()),
      ) ?? [],
    [data, query, kind, locallySolved],
  );
  const virtual = useVirtualizer({
    count: challenges.length,
    getScrollElement: () => listRef.current,
    estimateSize: () => 58,
    overscan: 8,
  });
  const challenge = data?.challenges.find((c) => c.challenge_id === selected),
    rawInitial = challenge && data?.presentations.get(challenge.presentation_id),
    initial = rawInitial ? asPresentation(rawInitial) : undefined;
  const solutions = data?.solutions.filter((s) => s.challenge_id === selected) ?? [];
  useEffect(() => {
    if (challenge && initial) {
      setWs(createWorkspace(challenge.challenge_id, initial));
      setHistory([]);
      setFuture([]);
    }
  }, [selected, data]);
  useEffect(() => {
    if (ws) {
      const timer = setTimeout(
        () => saveWorkspace(ws).catch(() => setNotice("IndexedDB 自动保存失败")),
        250,
      );
      return () => clearTimeout(timer);
    }
  }, [ws]);
  const node = ws?.nodes[ws.selectedId],
    path = ws ? pathTo(ws) : [],
    branches = ws ? Object.values(ws.nodes).sort((a, b) => b.depth - a.depth) : [],
    candidates = useMemo(() => (node ? deriveMoveCandidates(node.state) : []), [node]);
  function selectNode(id: string) {
    if (!ws || id === ws.selectedId) return;
    setHovered(null);
    setWs({ ...ws, selectedId: id });
  }
  function apply(id: MoveId) {
    if (!ws || challenge?.move_spec_version !== "ac-r2-v1") return;
    const next = addMove(ws, id);
    setHistory((x) => [...x, next.selectedId]);
    setFuture([]);
    setWs(next);
    setHovered(null);
  }
  function undo() {
    if (!ws || !history.length) return;
    const id = history.at(-1)!;
    const { workspace, step } = removeStep(ws, id);
    setFuture((x) => [step, ...x]);
    setHistory((x) => x.slice(0, -1));
    setHovered(null);
    setWs(workspace);
  }
  function redo() {
    if (!ws || !future.length) return;
    const step = future[0];
    setHistory((x) => [...x, step.id]);
    setFuture((x) => x.slice(1));
    setHovered(null);
    setWs(restoreStep(ws, step));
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
    }
    const built = addMoves(next, record.moves);
    next = built.workspace;
    setWs(next);
    setHistory(built.stepIds);
    setFuture([]);
    setNotice(`已导入 ${record.moves.length} 步候选分支`);
  }
  function useSolution(solution: PreparedSolution) {
    if (!initial || !Array.isArray(solution.moves)) return;
    const built = addMoves(
      createWorkspace(selected, initial, `${selected} / ${solution.file}`),
      solution.moves as number[],
    );
    setWs(built.workspace);
    setHistory(built.stepIds);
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
    <div className={`app ${libraryCollapsed ? "library-collapsed" : ""}`}>
      <header>
        <div>
          <span className="mark">AC</span>
          <h1>Direct Route Workbench</h1>
        </div>
        {challenge && node && (
          <div className="header-problem">
            <span>{challenge.challenge_id}</span>
            <b className={isTarget(node.state) ? "done" : ""}>
              {isTarget(node.state) ? "✓ 已达目标" : "目标 (x, y)"}
            </b>
          </div>
        )}
        <span className="dataset">
          {data.challenges.length.toLocaleString()} challenges · snapshot{" "}
          {data.meta.snapshot_time ?? "offline"}
        </span>
      </header>
      <aside className="library">
        <div className="section-title library-title">
          <span className="library-title-text">题库 · {challenges.length.toLocaleString()}</span>
          <button
            aria-label={libraryCollapsed ? "展开题库" : "折叠题库"}
            onClick={() => setLibraryCollapsed((x) => !x)}
          >
            {libraryCollapsed ? "›" : "‹"}
          </button>
        </div>
        <div className="library-content">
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
              <button
                className={kind === key ? "active" : ""}
                onClick={() => setKind(key)}
                key={key}
              >
                {label}
              </button>
            ))}
          </div>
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
      <main className="workbench-main">
        {challenge && node && ws && (
          <>
            {challenge.move_spec_version === "ac-r2-v1" ? (
              <PresentationWorkbench
                state={node.state}
                candidates={candidates}
                hoverPreview={hovered}
                ringVisible={ringVisible}
                onPreview={setHovered}
                onApply={apply}
              />
            ) : (
              <div className="stable-note">Stable AC 保持只读，不编辑或验证 257 个 move。</div>
            )}
          </>
        )}
      </main>
      <aside className="route-panel">
        <div className="route-panel-head">
          <span className="eyebrow">{challenge?.move_spec_version}</span>
          <label className="ring-toggle">
            <input
              type="checkbox"
              checked={ringVisible}
              onChange={(e) => setRingVisible(e.target.checked)}
            />
            显示环图
          </label>
        </div>
        {node && (
          <div className="metrics">
            <span>
              路径 <b>{node.depth}</b>
            </span>
            <span>
              总长度 <b>{totalLength(node.state)}</b>
            </span>
            <span>
              work <b>{node.work}</b>
            </span>
            <span>
              指数和{" "}
              <b>
                {exponentSums(node.state[0]).join(",")} / {exponentSums(node.state[1]).join(",")}
              </b>
            </span>
          </div>
        )}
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
            检查并导出
          </button>
        </section>
        {ws && <RouteList nodes={branches} selectedId={ws.selectedId} onSelect={selectNode} />}
        <section className="known">
          <div className="section-title">
            已知本地路线 <span>{solutions.length}</span>
          </div>
          {solutions.map((s, i) => (
            <button key={`${s.file}-${i}`} onClick={() => useSolution(s)}>
              <b>{s.file}</b>
              <span>{s.provenance}</span>
            </button>
          ))}
        </section>
      </aside>
      {notice && (
        <div className="notice" onClick={() => setNotice("")}>
          {notice}
        </div>
      )}
      {showChecker && ws && (
        <StepChecker
          path={path}
          selectedId={ws.selectedId}
          onSelect={selectNode}
          onClose={() => setShowChecker(false)}
        />
      )}
    </div>
  );
}
