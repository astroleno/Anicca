import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WorkspaceBar, WorkspaceRecovery } from "@/components/dialogue/WorkspaceBar";

it("opens only the other domains' same-origin dialogue pages without sending a workspace", () => {
  const { rerender } = render(<WorkspaceRecovery hostname="aitoshuu.art" />);
  screen.getByText("找回其他域名的工作区").click();
  const links = screen.getAllByRole("link");
  expect(links.map(link => link.getAttribute("href"))).toEqual([
    "https://aitoshuu.me/Anicca/dialogue", "https://tongye.me/Anicca/dialogue"
  ]);
  for (const link of links) expect(link).toHaveAttribute("rel", "noopener noreferrer");
  rerender(<WorkspaceRecovery hostname="localhost" />);
  expect(screen.queryByText("找回其他域名的工作区")).toBeNull();
});

describe("WorkspaceBar", () => {
  it("renders the current workspace and exposes the recent list on demand", async () => {
    const user = userEvent.setup();

    render(
      <WorkspaceBar
        currentWorkspaceId="workspace_current"
        currentTitle="Current Workspace"
        items={[
          {
            id: "workspace_current",
            title: "Current Workspace",
            createdAt: "2026-04-25T12:00:00.000Z",
            updatedAt: "2026-04-25T12:00:00.000Z",
            lastOpenedAt: "2026-04-27T12:00:00.000Z",
            nodeCount: 2,
            entryCount: 1,
            focusedNodeId: "node_current"
          },
          {
            id: "workspace_other",
            title: "Other Workspace",
            createdAt: "2026-04-24T12:00:00.000Z",
            updatedAt: "2026-04-24T12:00:00.000Z",
            lastOpenedAt: "2026-04-26T12:00:00.000Z",
            nodeCount: 1,
            entryCount: 1,
            focusedNodeId: "node_other"
          }
        ]}
        statusMessage={null}
        onCreate={vi.fn()}
        onSelect={vi.fn()}
        onRename={vi.fn()}
        onExport={vi.fn()}
        onImport={vi.fn()}
      />
    );

    expect(
      screen.getByText("Current Workspace", { selector: "strong" })
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "更多" }));
    expect(screen.getByRole("button", { name: "Other Workspace" })).toBeInTheDocument();
  });

  it("calls onCreate when creating a workspace", async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn();

    render(
      <WorkspaceBar
        currentWorkspaceId="workspace_current"
        currentTitle="Current Workspace"
        items={[]}
        statusMessage={null}
        onCreate={onCreate}
        onSelect={vi.fn()}
        onRename={vi.fn()}
        onExport={vi.fn()}
        onImport={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: "更多" }));
    await user.click(screen.getByRole("button", { name: "新建工作区" }));

    expect(onCreate).toHaveBeenCalledTimes(1);
  });

  it("calls onSelect when switching to another workspace", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();

    render(
      <WorkspaceBar
        currentWorkspaceId="workspace_current"
        currentTitle="Current Workspace"
        items={[
          {
            id: "workspace_other",
            title: "Other Workspace",
            createdAt: "2026-04-24T12:00:00.000Z",
            updatedAt: "2026-04-24T12:00:00.000Z",
            lastOpenedAt: "2026-04-26T12:00:00.000Z",
            nodeCount: 1,
            entryCount: 1,
            focusedNodeId: "node_other"
          }
        ]}
        statusMessage={null}
        onCreate={vi.fn()}
        onSelect={onSelect}
        onRename={vi.fn()}
        onExport={vi.fn()}
        onImport={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: "更多" }));
    await user.click(screen.getByRole("button", { name: "Other Workspace" }));

    expect(onSelect).toHaveBeenCalledWith("workspace_other");
  });

  it("calls onRename with the edited title", async () => {
    const user = userEvent.setup();
    const onRename = vi.fn();

    render(
      <WorkspaceBar
        currentWorkspaceId="workspace_current"
        currentTitle="Current Workspace"
        items={[]}
        statusMessage={null}
        onCreate={vi.fn()}
        onSelect={vi.fn()}
        onRename={onRename}
        onExport={vi.fn()}
        onImport={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: "更多" }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重命名工作区" }));
    const field = screen.getByRole("textbox", { name: "工作区名称" }) as HTMLInputElement;
    expect(field).toHaveFocus();
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length]);
    await user.clear(field);
    await user.type(screen.getByLabelText("工作区名称"), "Renamed Workspace");
    await user.click(screen.getByRole("button", { name: "保存工作区名称" }));

    expect(onRename).toHaveBeenCalledWith("Renamed Workspace");
    await waitFor(() => expect(screen.getByRole("button", { name: "更多" })).toHaveFocus());
  });

  it("moves focus into the overflow popover and returns it on Escape", async () => {
    const user = userEvent.setup();

    render(
      <WorkspaceBar
        currentWorkspaceId="workspace_current"
        currentTitle="Current Workspace"
        items={[]}
        statusMessage={null}
        onCreate={vi.fn()}
        onSelect={vi.fn()}
        onRename={vi.fn()}
        onExport={vi.fn()}
        onImport={vi.fn()}
      />
    );

    const moreButton = screen.getByRole("button", { name: "更多" });
    await user.click(moreButton);

    const renameButton = screen.getByRole("button", { name: "重命名工作区" });
    await waitFor(() => expect(renameButton).toHaveFocus());

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: "重命名工作区" })).not.toBeInTheDocument();
    await waitFor(() => expect(moreButton).toHaveFocus());
  });

  it("focuses the rename input and returns to More when the edit is cancelled", async () => {
    const user = userEvent.setup();

    render(
      <WorkspaceBar
        currentWorkspaceId="workspace_current"
        currentTitle="Current Workspace"
        items={[]}
        statusMessage={null}
        onCreate={vi.fn()}
        onSelect={vi.fn()}
        onRename={vi.fn()}
        onExport={vi.fn()}
        onImport={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: "更多" }));
    await user.click(await screen.findByRole("button", { name: "重命名工作区" }));

    await waitFor(() => expect(screen.getByLabelText("工作区名称")).toHaveFocus());
    await user.type(screen.getByLabelText("工作区名称"), " discarded");
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.queryByLabelText("工作区名称")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "更多" })).toHaveFocus());
    await user.click(screen.getByRole("button", { name: "更多" }));
    await user.click(screen.getByRole("button", { name: "重命名工作区" }));
    expect(screen.getByLabelText("工作区名称")).toHaveValue("Current Workspace");
  });

  it("dismisses on an outside input click without returning focus to More",async()=>{
    const user=userEvent.setup();
    render(<><WorkspaceBar currentWorkspaceId="workspace_current" currentTitle="Current Workspace" items={[]}
      statusMessage={null} onCreate={vi.fn()} onSelect={vi.fn()} onRename={vi.fn()} onExport={vi.fn()} onImport={vi.fn()} />
      <input aria-label="正在写的想法" /></>);
    await user.click(screen.getByRole("button",{name:"更多"}));
    await user.click(screen.getByRole("textbox",{name:"正在写的想法"}));
    expect(screen.getByRole("button",{name:"更多"})).toHaveAttribute("aria-expanded","false");
    expect(screen.getByRole("textbox",{name:"正在写的想法"})).toHaveFocus();
  });
});
