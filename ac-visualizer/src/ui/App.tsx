import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { deriveMoveCandidates } from "../application/move-candidates";
import { asPresentation, exponentSums, isTarget, totalLength, type MoveId } from "../domain/ac";
import { loadData, type PreparedSolution } from "../data/runtime";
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
    [kind, setKind] = useState("all"),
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
    initial =
      rawInitial && challenge?.move_spec_version === "ac-r2-v1"
        ? asPresentation(rawInitial as readonly [readonly number[], readonly number[]])
        : undefined;
  const solutions = data?.solutions.filter((s) => s.challenge_id === selected) ?? [];
  useEffect(() => {
    if (!challenge || !initial) return setProblem(null);
    if (pendingRecentRestore.current?.challengeId === challenge.challenge_id) {
      setProblem(pendingRecentRestore.current);
      pendingRecentRestore.current = null;
      return;
    }
    const cached = pendingRestore.current;
    pendingRestore.current = null;
    const compact = restoreCompactSession(initial, challenge.challenge_id, cached);
    if (compact) {
      setProblem(compact);
      return;
    }
    if (!cached && !attemptedRecentRestore.current && data) {
      attemptedRecentRestore.current = true;
      setProblem(RouteSession.create(challenge.challenge_id, initial));
      let cancelled = false;
      restoreRecentSession((challengeId) => {
        const entry = data.challenges.find((item) => item.challenge_id === challengeId);
        const presentation = entry && data.presentations.get(entry.presentation_id);
        return presentation && entry?.move_spec_version === "ac-r2-v1"
          ? asPresentation(presentation as readonly [readonly number[], readonly number[]])
          : undefined;
      })
        .then((restored) => {
          if (cancelled) return;
          if (!restored) {
            setProblem(RouteSession.create(challenge.challenge_id, initial));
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
          setProblem(RouteSession.create(challenge.challenge_id, initial));
        });
      return () => {
        cancelled = true;
      };
    }
    setProblem(RouteSession.create(challenge.challenge_id, initial));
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
    if (!problem || challenge?.move_spec_version !== "ac-r2-v1") return;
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
    const imported = importRouteTxt(await file.text(), challenge.challenge_id, initial);
    if (!imported.session) return setNotice(imported.error ?? "导入失败");
    setProblem(imported.session);
    setNotice(`已按顺序导入 ${imported.session.stepCount} 步`);
  }
  function useSolution(solution: PreparedSolution) {
    if (!initial || !Array.isArray(solution.moves)) return;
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
            <span>{challenge.challenge_id}</span>
            <b className={node && isTarget(node.state) ? "done" : ""}>
              {node ? (isTarget(node.state) ? "✓ 已达目标" : "目标 (x, y)") : "静态展示"}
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
        {challenge &&
          (challenge.move_spec_version === "ac-r2-v1" ? (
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
