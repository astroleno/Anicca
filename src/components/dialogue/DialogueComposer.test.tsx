import { act, fireEvent, render, screen } from "@testing-library/react";
import { DialogueComposer } from "./DialogueComposer";

it("names the continuation in the idle field and restores its full target for editing", () => {
  const onResetTarget = vi.fn();
  render(<DialogueComposer quiet target={{ nodeId: "seed", label: "不必回答，也能靠近", kind: "assistant", displayRole: "node" }}
    value="" disabled={false} pendingAction={null} errorState={null} onChange={vi.fn()} onSubmit={vi.fn()} onResetTarget={onResetTarget} />);
  fireEvent.focus(screen.getByRole("button", { name: "生成" }));
  const field = screen.getByPlaceholderText("接着「不必回答」写…");
  expect(screen.queryByLabelText("续写对象")).toBeNull();
  fireEvent.focus(field);
  expect(screen.getByLabelText("续写对象")).toHaveTextContent("基于「不必回答，也能靠近」");
  fireEvent.click(screen.getByRole("button", { name: "写新想法" }));
  expect(onResetTarget).toHaveBeenCalledOnce();
});

it("distinguishes a continuation from a new thought, and freezes its target while pending", () => {
  const onResetTarget = vi.fn();
  const props = { target: { nodeId: "seed-a", label: "身体识路", kind: "assistant" as const, displayRole: "node" as const },
    value: "补充", disabled: false, pendingAction: null, errorState: null, onChange: vi.fn(), onSubmit: vi.fn(), onResetTarget };
  const view = render(<DialogueComposer {...props} />);
  expect(screen.getByLabelText("续写对象")).toHaveTextContent("基于「身体识路」");
  fireEvent.click(screen.getByRole("button", { name: "写新想法" }));
  expect(onResetTarget).toHaveBeenCalledOnce();
  view.rerender(<DialogueComposer {...props} disabled pendingAction="branches" />);
  expect(screen.getByLabelText("续写对象")).toHaveTextContent("本次基于「身体识路」");
  expect(screen.getByRole("button", { name: "写新想法" })).toBeDisabled();
  view.rerender(<DialogueComposer {...props} target={{ nodeId: null, label: "新的想法", kind: "root", displayRole: "node" }} />);
  // A fresh thought needs no caption: the placeholder already says what happens.
  expect(screen.queryByLabelText("续写对象")).not.toBeInTheDocument();
  expect(screen.getByRole("textbox", { name: "输入" })).toHaveValue("补充");
});

it("shows elapsed time without inventing server progress and releases the timer", () => {
  vi.useFakeTimers();
  try {
    const cancel = vi.fn();
    const { unmount } = render(<DialogueComposer target={{ nodeId: null, label: "新的想法", kind: "root", displayRole: "node" }}
      value="保留我的想法" disabled pendingAction="branches" errorState={null} onChange={vi.fn()} onSubmit={vi.fn()} onCancel={cancel} />);
    expect(screen.getByLabelText("已用时间")).toHaveTextContent("0 秒");
    act(() => vi.advanceTimersByTime(12000));
    expect(screen.getByLabelText("已用时间")).toHaveTextContent("12 秒");
    expect(screen.getByText("还在生成，输入内容仍可修改")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "输入" })).toHaveValue("保留我的想法");
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(cancel).toHaveBeenCalledOnce();
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  } finally { vi.useRealTimers(); }
});

it("keeps a single clock with the action until the quiet stage needs a longer wait message", () => {
  vi.useFakeTimers();
  try {
    const { unmount } = render(<DialogueComposer quiet target={{ nodeId: null, label: "正 / 反", kind: "root", displayRole: "node" }}
      value="" disabled pendingAction="synthesis" errorState={null} onChange={vi.fn()} onSubmit={vi.fn()} onCancel={vi.fn()} />);
    const pending = screen.getByRole("button", { name: "合成中…" });
    expect(pending).toContainElement(screen.getByLabelText("已用时间"));
    expect(screen.getByPlaceholderText("继续写…")).toBeEnabled();
    expect(screen.getByRole("button", { name: "取消" })).toBeEnabled();
    act(() => vi.advanceTimersByTime(30000));
    expect(pending).not.toContainElement(screen.getByLabelText("已用时间"));
    expect(screen.getByLabelText("已用时间")).toHaveTextContent("30 秒");
    expect(screen.getByText(/久一点/)).toBeInTheDocument();
    unmount();
  } finally { vi.useRealTimers(); }
});

it("fits wrapped writing after a width change without mutating height during resize delivery", () => {
  let resized: ResizeObserverCallback = () => {};
  const frames = new Map<number, FrameRequestCallback>(); let nextFrame = 0;
  const disconnect = vi.fn();
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: ResizeObserverCallback) { resized = callback; }
    observe() {}
    disconnect = disconnect;
  });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { frames.set(++nextFrame, callback); return nextFrame; });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  try {
    const view = render(<DialogueComposer target={{ nodeId: null, label: "新的想法", kind: "root", displayRole: "node" }}
      value="在窄屏继续写一段会换行的问题" disabled={false} pendingAction={null} errorState={null} onChange={vi.fn()} onSubmit={vi.fn()} />);
    const field = screen.getByRole("textbox", { name: "输入" });
    let width = 200;
    Object.defineProperty(field, "clientWidth", { get: () => width });
    Object.defineProperty(field, "scrollHeight", { get: () => 88 });
    const deliver = () => resized([], {} as ResizeObserver);
    act(deliver);
    expect(field.style.height).toBe("44px");
    width = 180; act(deliver);
    expect(frames.size).toBe(1);
    act(() => { const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback(0)); });
    expect(field.style.height).toBe("88px");
    width = 160; act(deliver); expect(frames.size).toBe(1);
    view.unmount();
    expect(frames.size).toBe(0); expect(disconnect).toHaveBeenCalledOnce();
  } finally { vi.unstubAllGlobals(); }
});
