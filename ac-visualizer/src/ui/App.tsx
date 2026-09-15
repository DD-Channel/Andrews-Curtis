import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { deriveMoveCandidates } from "../application/move-candidates";
import { exponentSums, isTarget, totalLength, type MoveId } from "../domain/ac";
import {
  loadData,
  type ChallengeKind,
  type ChallengeSort,
  type LocalSolutionFilter,
  type KnownRoute,
  type SolveFilter,
} from "../data/runtime";
import { saveWorkspace } from "../workspace/db";
import { loadCurrentSession } from "../workspace/current-session";
import {
  importRouteTxt,
  restoreCompactSession,
  restoreRecentSession,
  RouteSession,
} from "../application/route-session";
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
  const [initialSession] = useState(loadCurrentSession);
  const pendingRestore = useRef(initialSession),
    attemptedRecentRestore = useRef(false),
    pendingRecentRestore = useRef<RouteSession | null>(null);
  const [data, setData] = useState<Awaited<ReturnType<typeof loadData>> | null>(null),
    [query, setQuery] = useState(""),
    [kind, setKind] = useState<ChallengeKind>("all"),
    [solvedFilter, setSolvedFilter] = useState<SolveFilter>("all"),
    [localFilter, setLocalFilter] = useState<LocalSolutionFilter>("all"),
    [sort, setSort] = useState<ChallengeSort>("number"),
    [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc"),
    [selected, setSelected] = useState(initialSession?.challengeId ?? "ac-00001");
  const [problem, setProblem] = useState<RouteSession | null>(null),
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
  const challenges = useMemo(
    () =>
      data?.find({
        text: query,
        kind,
        solved: solvedFilter,
        local: localFilter,
        sort,
        direction: sortDirection,
      }) ?? [],
    [data, query, kind, solvedFilter, localFilter, sort, sortDirection],
  );
  const virtual = useVirtualizer({
    count: challenges.length,
    getScrollElement: () => listRef.current,
    estimateSize: () => 42,
    overscan: 8,
  });
  const challenge = data?.challenge(selected),
    initial = challenge?.moveSpecVersion === "ac-r2-v1" ? challenge.presentation : undefined;
  const solutions = challenge?.knownRoutes ?? [];
  useEffect(() => {
    if (!challenge || !initial) return setProblem(null);
    if (pendingRecentRestore.current?.challengeId === challenge.id) {
      setProblem(pendingRecentRestore.current);
      pendingRecentRestore.current = null;
      return;
    }
    const cached = pendingRestore.current;
    pendingRestore.current = null;
    const compact = restoreCompactSession(initial, challenge.id, cached);
    if (compact) {
      setProblem(compact);
      return;
    }
    if (!cached && !attemptedRecentRestore.current && data) {
      attemptedRecentRestore.current = true;
      setProblem(RouteSession.create(challenge.id, initial));
      let cancelled = false;
      restoreRecentSession((challengeId) => {
        const entry = data.challenge(challengeId);
        return entry?.moveSpecVersion === "ac-r2-v1" ? entry.presentation : undefined;
      })
        .then((restored) => {
          if (cancelled) return;
          if (!restored) {
            setProblem(RouteSession.create(challenge.id, initial));
            return;
          }
          if (restored.challengeId === selected) setProblem(restored);
          else {
            pendingRecentRestore.current = restored;
            setSelected(restored.challengeId);
          }
        })
        .catch(() => {
          setNotice("IndexedDB 恢复失败");
          setProblem(RouteSession.create(challenge.id, initial));
        });
      return () => {
        cancelled = true;
      };
    }
    setProblem(RouteSession.create(challenge.id, initial));
  }, [selected, data]);
  useEffect(() => {
    if (problem) {
      const cached = problem.saveSync();
      if (!cached) setNotice("当前题目缓存失败");
      const timer = setTimeout(
        () => saveWorkspace(problem.snapshot()).catch(() => setNotice("IndexedDB 自动保存失败")),
        250,
      );
      return () => clearTimeout(timer);
    }
  }, [problem]);
  const node = problem?.viewedStep,
    path = problem?.viewedRoute ?? [],
    routeNodes = problem ? [...problem.route].reverse() : [],
    candidates = useMemo(() => (node ? deriveMoveCandidates(node.state) : []), [node]);
  function selectNode(id: string) {
    if (!problem || id === problem.selectedStepId) return;
    setHovered(null);
    setProblem(problem.view(id));
  }
  function apply(id: MoveId) {
    if (!problem || challenge?.moveSpecVersion !== "ac-r2-v1") return;
    if (!problem.isViewingTail) return setNotice("正在查看历史步骤；请先返回路线末尾再执行操作");
    setProblem(problem.append(id));
    setHovered(null);
  }
  function undo() {
    if (!problem?.canUndo) return;
    setHovered(null);
    setProblem(problem.undo());
  }
  function redo() {
    if (!problem?.canRedo) return;
    setHovered(null);
    setProblem(problem.redo());
  }
  async function importTxt(file: File) {
    if (!challenge || !initial) return;
    const imported = importRouteTxt(await file.text(), challenge.id, initial);
    if (!imported.session) return setNotice(imported.error ?? "导入失败");
    setProblem(imported.session);
    setNotice(`已按顺序导入 ${imported.session.stepCount} 步`);
  }
  function useSolution(solution: KnownRoute) {
    if (!initial) return;
    try {
      setProblem(
        RouteSession.fromMoves(selected, initial, solution.moves, `${selected} / ${solution.file}`),
      );
    } catch (error) {
      if (error instanceof RangeError) return setNotice("本地路线包含 move 0–13 以外的操作");
      throw error;
    }
  }
  function validateAndExport() {
    if (!problem || !initial) return;
    const exported = problem.export(initial, data!.meta.limits);
    if (!exported.ok)
      return setNotice(
        `验证失败：${exported.validation.code}${exported.validation.moveIndex == null ? "" : `（第 ${exported.validation.moveIndex + 1} 步）`}`,
      );
    download(`${selected}.txt`, exported.text!);
    setNotice(`验证通过：已导出 ${problem.operations.length} 步`);
  }
  function changeSort(next: ChallengeSort) {
    if (sort === next) setSortDirection((value) => (value === "asc" ? "desc" : "asc"));
    else {
      setSort(next);
      setSortDirection("asc");
    }
  }
  const sortMark = (column: ChallengeSort) =>
    sort === column ? (sortDirection === "asc" ? " ↑" : " ↓") : "";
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
        {challenge && (
          <div className="header-problem">
            <span>{challenge.id}</span>
            <b className={node && isTarget(node.state) ? "done" : ""}>
              {node ? (isTarget(node.state) ? "✓ 已达目标" : "目标 (x, y)") : "静态展示"}
            </b>
          </div>
        )}
        <span className="dataset">
          {data.size.toLocaleString()} challenges · snapshot {data.meta.snapshotTime ?? "offline"}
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
          <div className="library-filters">
            <label>
              类型
              <select
                value={kind}
                onChange={(event) => setKind(event.target.value as ChallengeKind)}
              >
                <option value="all">全部</option>
                <option value="ac">AC</option>
                <option value="sac">Stable AC</option>
              </select>
            </label>
            <label>
              远端状态
              <select
                value={solvedFilter}
                onChange={(event) => setSolvedFilter(event.target.value as SolveFilter)}
              >
                <option value="all">全部</option>
                <option value="solved">已求解</option>
                <option value="unsolved">未求解</option>
              </select>
            </label>
            <label>
              本地有解
              <select
                value={localFilter}
                onChange={(event) => setLocalFilter(event.target.value as LocalSolutionFilter)}
              >
                <option value="all">全部</option>
                <option value="yes">是</option>
                <option value="no">否</option>
              </select>
            </label>
          </div>
        </div>
        <div className="challenge-table" role="table" aria-label="题目列表">
          <div className="challenge-table-head" role="row">
            <button role="columnheader" onClick={() => changeSort("number")}>
              题目{sortMark("number")}
            </button>
            <button role="columnheader" onClick={() => changeSort("remote")}>
              远端最短{sortMark("remote")}
            </button>
            <button role="columnheader" onClick={() => changeSort("local")}>
              本地最短{sortMark("local")}
            </button>
          </div>
          <div className="challenge-list" ref={listRef} role="rowgroup">
            <div style={{ height: virtual.getTotalSize(), position: "relative" }}>
              {virtual.getVirtualItems().map((item) => {
                const c = challenges[item.index];
                return (
                  <button
                    key={c.id}
                    className={`challenge ${selected === c.id ? "selected" : ""}`}
                    style={{ transform: `translateY(${item.start}px)` }}
                    onClick={() => setSelected(c.id)}
                    role="row"
                  >
                    <span role="cell" className="challenge-id">
                      <b>{c.id}</b>
                      <small>{c.moveSpecVersion === "ac-r2-v1" ? "AC" : "Stable"}</small>
                    </span>
                    <span role="cell" className={c.status === "solved" ? "solved" : "unsolved"}>
                      {c.bestLength ?? "—"}
                    </span>
                    <span role="cell" className={c.locallySolved ? "solved" : "unsolved"}>
                      {c.localBestLength ?? "—"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </aside>
      <main className="workbench-main">
        {challenge &&
          (challenge.moveSpecVersion === "ac-r2-v1" ? (
            node && (
              <PresentationWorkbench
                state={node.state}
                candidates={candidates}
                hoverPreview={hovered}
                ringVisible={ringVisible}
                onPreview={setHovered}
                onApply={apply}
              />
            )
          ) : (
            <div className="stable-note">Stable AC 仅用于静态显示，不进入可编辑操作序列。</div>
          ))}
      </main>
      <aside className="route-panel">
        <div className="route-panel-head">
          <span className="eyebrow">{challenge?.moveSpecVersion}</span>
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
            <button onClick={undo} disabled={!problem?.canUndo}>
              撤销
            </button>
            <button onClick={redo} disabled={!problem?.canRedo}>
              重做
            </button>
          </div>
          <button disabled={!problem} onClick={() => importRef.current?.click()}>
            导入 TXT
          </button>
          <input
            hidden
            ref={importRef}
            type="file"
            accept=".txt,text/plain"
            onChange={(e) => e.target.files?.[0] && importTxt(e.target.files[0])}
          />
          <button disabled={!problem} onClick={() => setShowChecker(true)}>
            步骤检查器
          </button>
          <button disabled={!problem} className="primary" onClick={validateAndExport}>
            检查并导出
          </button>
        </section>
        {problem && (
          <RouteList nodes={routeNodes} selectedId={problem.selectedStepId} onSelect={selectNode} />
        )}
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
      {showChecker && problem && (
        <StepChecker
          path={path}
          selectedId={problem.selectedStepId}
          onSelect={selectNode}
          onClose={() => setShowChecker(false)}
        />
      )}
    </div>
  );
}
