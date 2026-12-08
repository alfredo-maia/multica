import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@multica/core/api";
import { issueUnreadKeys } from "@multica/core/issues/unread";
import { ScrollRestorationProvider } from "../platform/scroll-restoration";
import { PdcaPage } from "./pdca-page";

vi.mock("@multica/core/api", () => ({
  api: {
    listIssues: vi.fn(),
    listTimeline: vi.fn(),
    listIssueSubscribers: vi.fn(),
    listTasksByIssue: vi.fn(),
    listIssueUnread: vi.fn(),
    listIssueWorkflows: vi.fn(),
    markIssueRead: vi.fn(),
    markIssueUnread: vi.fn(),
  },
}));
vi.mock("@multica/core/agents", () => ({
  agentTaskSnapshotOptions: () => ({ queryKey: ["tasks"], queryFn: async () => [{ issue_id: "busy", status: "running" }] }),
}));
vi.mock("@multica/core/auth", () => ({
  useAuthStore: Object.assign((select: (s: unknown) => unknown) => select({ user: { id: "me" } }), {
    getState: () => ({ user: { id: "me" } }),
  }),
}));
vi.mock("@multica/core/hooks", () => ({ useWorkspaceId: () => "ws" }));
vi.mock("@multica/core/paths", () => ({
  useWorkspacePaths: () => ({ issueDetail: (ref: string) => `/acme/issues/${ref}` }),
  issueRouteRef: (issue: { identifier: string }) => issue.identifier,
}));
vi.mock("@multica/core/projects/queries", () => ({
  projectListOptions: () => ({ queryKey: ["projects"], queryFn: async () => [{ id: "p1", title: "Expedição" }, { id: "p2", title: "Vendas" }, { id: "p3", title: "Vazio" }] }),
}));
vi.mock("../projects/components/project-icon", () => ({ ProjectIcon: () => null }));
vi.mock("@multica/core/issue-statuses/hooks", () => ({
  useIssueStatuses: () => ({
    categoryOf: (key: string) => (["backlog", "todo"].includes(key) ? "unstarted" : key === "done" ? "done" : key === "cancelled" ? "closed" : "started"),
    colorOf: () => null,
    iconOf: () => null,
  }),
}));
vi.mock("../workflows/step-handler", () => ({ useStepHandlerLabel: () => (step?: { handler: { id?: string } }) => step?.handler.id ?? null }));
vi.mock("../common/actor-avatar", () => ({ ActorAvatar: () => null }));
vi.mock("../i18n", () => ({ useLocale: () => "pt-BR", useT: () => ({ t: () => "" }) }));
vi.mock("../issues/utils/status-label", () => ({ useStatusLabel: () => (status: string) => status }));
vi.mock("../layout/page-header", () => ({ PAGE_GUTTER: "", PageHeader: ({ children }: { children: ReactNode }) => <header>{children}</header> }));
const nav = vi.hoisted(() => ({ openInNewTab: undefined as (() => void) | undefined }));
vi.mock("../navigation", () => ({
  useNavigation: () => nav,
  AppLink: ({ href, target, children }: { href: string; target?: string; children: ReactNode }) => <a href={href} target={target}>{children}</a>,
}));

const H = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * H).toISOString();
const issue = (id: string, number: number, status: string) => ({
  id, number, status, identifier: `T-${number}`, title: `Title ${id}`, created_at: ago(50), updated_at: ago(1), last_activity_at: ago(1),
});
const moved = (hours: number, to: string) => ({ type: "activity", id: `${to}${hours}`, action: "status_changed", created_at: ago(hours), details: { from: "in_progress", to } });
const finished = (hours: number) => ({ type: "activity", id: `f${hours}`, action: "task_completed", created_at: ago(hours) });

const ISSUES = [issue("late", 1, "in_review"), issue("early", 2, "blocked"), issue("busy", 3, "blocked"), issue("todo", 4, "todo"), issue("odd", 5, "status_novo")];
const TIMELINES: Record<string, unknown[]> = {
  late: [moved(3, "in_review"), finished(2)],
  early: [moved(20, "blocked"), finished(19)],
  busy: [moved(30, "blocked")],
};

let client: QueryClient;
const open = () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  return render(<QueryClientProvider client={client}><PdcaPage /></QueryClientProvider>);
};
const group = (name: RegExp) => within(screen.getByRole("region", { name }));
const readings = (id: string) => within(screen.getByRole("group", { name: new RegExp(`^${id}:`) }));
const pressed = (id: string) => readings(id).getByRole("button", { pressed: true }).textContent;

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.listIssues).mockResolvedValue({ issues: ISSUES, total: ISSUES.length } as never);
  vi.mocked(api.listTimeline).mockImplementation(async (id) => (TIMELINES[id] ?? []) as never);
  vi.mocked(api.listIssueSubscribers).mockResolvedValue([{ user_type: "member", user_id: "me", reason: "creator", created_at: ago(50) }] as never);
  vi.mocked(api.listTasksByIssue).mockResolvedValue([]);
  vi.mocked(api.listIssueUnread).mockResolvedValue([{ issue_id: "late", outcome: "completed", agent_id: null, task_id: null, comment_id: null, created_at: ago(2) }]);
  vi.mocked(api.markIssueRead).mockResolvedValue(undefined as never);
  const step = (status_key: string, id?: string) => ({ status_key, instructions: "", handler: id ? { type: "agent", id } : { type: "none" } });
  vi.mocked(api.listIssueWorkflows).mockResolvedValue({
    total: 1,
    workflows: [{ id: "fast", name: "Fast", is_default: true, steps: [step("backlog"), step("todo", "triagem"), step("in_review", "qa"), step("blocked"), step("done"), step("cancelled")] }],
  } as never);
  vi.mocked(api.markIssueUnread).mockResolvedValue(undefined as never);
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.resetAllMocks();
});

describe("PdcaPage", () => {
  it("groups every open issue, with whoever stopped first on top", async () => {
    open();
    await waitFor(() => expect(group(/^Sua fila/).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/acme/issues/T-2", "/acme/issues/T-1"]));
    expect(group(/^Codando/).getByText("Title busy")).toBeInTheDocument();
    expect(group(/^Backlog/).getByText("Title todo")).toBeInTheDocument();
    expect(group(/^Sem fase/).getByText("Title odd")).toBeInTheDocument();
  });

  it("draws the present on the left and the past on the right", async () => {
    open();
    const bar = async (status: string) => parseFloat((await screen.findByTitle(new RegExp(`^${status} .*\\(19h|^${status} .*\\(20h`))).style.left);
    expect(await bar("blocked")).toBeCloseTo(0);
    const before = screen.getAllByTitle(/^in_progress /).map((el) => parseFloat(el.style.left));
    expect(Math.min(...before)).toBeGreaterThan(0);
  });

  it("says who is being answered now, and draws it next to the present", async () => {
    vi.mocked(api.listTasksByIssue).mockImplementation(async (id) => (id === "early" ? [{ status: "completed", started_at: ago(0.1), completed_at: ago(0.05) }] : []) as never);
    open();
    const row = within((await screen.findByText("Title early")).closest("li")!);
    expect(await row.findByText("Em conversa")).toBeInTheDocument();
    expect(parseFloat(row.getAllByTitle(/^Em atividade/).at(-1)!.style.left)).toBeCloseTo(0);
    expect(within(screen.getByText("Title late").closest("li")!).getByText("Parada 2h")).toBeInTheDocument();
  });

  it("filters by phase and back", async () => {
    open();
    await screen.findByText("Title late");
    const filter = screen.getByTestId("pdca-count-C").closest("button")!;
    expect(screen.getByTestId("pdca-count-A")).toHaveTextContent("2");
    fireEvent.click(filter);
    expect(screen.getAllByRole("link")).toHaveLength(1);
    fireEvent.click(filter);
    expect(screen.getAllByRole("link")).toHaveLength(5);
  });

  it("filters by project, counts only its issues and remembers it", async () => {
    const project: Record<string, string> = { late: "p1", early: "p2", todo: "p1" };
    vi.mocked(api.listIssues).mockResolvedValue({ issues: ISSUES.map((i) => ({ ...i, project_id: project[i.id] ?? null })), total: ISSUES.length } as never);
    const { unmount } = open();
    fireEvent.click(await screen.findByRole("button", { name: "Projeto: Todos os projetos" }));
    const option = await screen.findByRole("button", { name: /^Expedição/ });
    await waitFor(() => expect(option).toHaveTextContent("1 na fila"));
    expect(screen.queryByRole("button", { name: /^Vazio/ })).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("Buscar projeto…"), { target: { value: "expedicao" } });
    expect(screen.queryByRole("button", { name: /^Vendas/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Expedição/ }));
    const shown = () => screen.getAllByRole("link", { hidden: true }).map((a) => a.getAttribute("href")).sort();
    await waitFor(() => expect(shown()).toEqual(["/acme/issues/T-1", "/acme/issues/T-4"]));
    expect(screen.getByTestId("pdca-count-A")).toHaveTextContent("0");
    unmount();
    open();
    expect(await screen.findByRole("button", { name: "Projeto: Expedição" })).toBeInTheDocument();
    await waitFor(() => expect(shown()).toEqual(["/acme/issues/T-1", "/acme/issues/T-4"]));
  });

  it("says when the project has no open issue, and forgets a deleted one", async () => {
    localStorage.setItem("multica_pdca_project:me:ws", "p3");
    const { unmount } = open();
    expect(await screen.findByText("Nenhuma tarefa aberta neste projeto")).toBeInTheDocument();
    unmount();
    localStorage.setItem("multica_pdca_project:me:ws", "deleted");
    open();
    await waitFor(() => expect(screen.getAllByRole("link")).toHaveLength(5));
  });

  it("shows the same queue by the workflow's columns, and remembers the view", async () => {
    const { unmount } = open();
    fireEvent.click(await screen.findByRole("button", { name: "Esteira" }));
    const strip = within(await screen.findByRole("group", { name: "Fast" }));
    expect(strip.getAllByRole("button").map((el) => el.textContent)).toEqual(["backlog0", "todotriagem1", "in_reviewqa1", "blocked2", "Fora da esteira1"]);
    await waitFor(() => expect(group(/^Sua fila/).getAllByRole("link")).toHaveLength(3));
    expect(group(/^Com a IA/).getByText("Title busy")).toBeInTheDocument();
    expect(pressed("T-1")).toBe("Não lido");
    fireEvent.click(strip.getByRole("button", { name: /^in_review/ }));
    expect(screen.getAllByRole("link")).toHaveLength(1);
    unmount();
    open();
    expect(await screen.findByRole("group", { name: "Fast" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "PDCA" }));
    expect(screen.getByTestId("pdca-count-A")).toBeInTheDocument();
  });

  it("offers to retry when the workflows do not load", async () => {
    vi.mocked(api.listIssueWorkflows).mockRejectedValueOnce(new Error("offline"));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Esteira" }));
    fireEvent.click(within(await screen.findByRole("alert")).getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByRole("group", { name: "Fast" })).toBeInTheDocument();
  });

  it("opens issues in another tab of the app, in place on the web", async () => {
    const web = open();
    expect((await screen.findByText("Title late")).closest("a")).not.toHaveAttribute("target");
    web.unmount();
    nav.openInNewTab = () => {};
    open();
    expect((await screen.findByText("Title late")).closest("a")).toHaveAttribute("target", "_blank");
    nav.openInNewTab = undefined;
  });

  it("comes back to its tab with the same phase and period", async () => {
    const saved = new Map<string, string | undefined>();
    const adapter = { get: () => undefined, getViewState: (key: string) => saved.get(key), setViewState: (key: string, value?: string) => void saved.set(key, value) };
    const openTab = () => {
      client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      return render(<QueryClientProvider client={client}><ScrollRestorationProvider adapter={adapter}><PdcaPage /></ScrollRestorationProvider></QueryClientProvider>);
    };
    const first = openTab();
    await screen.findByText("Title late");
    fireEvent.click(screen.getByTestId("pdca-count-C").closest("button")!);
    fireEvent.click(screen.getByRole("button", { name: "30 dias" }));
    first.unmount();
    openTab();
    await screen.findByText("Title late");
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "30 dias" })).toHaveAttribute("aria-pressed", "true");
  });

  it("takes unread and read from the server, and follows its changes", async () => {
    open();
    await waitFor(() => expect([pressed("T-1"), pressed("T-2")]).toEqual(["Não lido", "Lido"]));
    act(() => client.setQueryData(issueUnreadKeys.all("ws"), []));
    await waitFor(() => expect(pressed("T-1")).toBe("Lido"));
  });

  it("writes a correction to the server and leaves the queue when answered", async () => {
    open();
    await waitFor(() => expect(pressed("T-2")).toBe("Lido"));
    fireEvent.click(readings("T-2").getByRole("button", { name: "Não lido" }));
    await waitFor(() => expect(api.markIssueUnread).toHaveBeenCalledWith("early"));
    fireEvent.click(readings("T-1").getByRole("button", { name: "Respondido" }));
    await waitFor(() => expect(api.markIssueRead).toHaveBeenCalledWith("late"));
    await waitFor(() => expect(group(/^Respondidas/).getByText("Title late")).toBeInTheDocument());
  });

  it("offers to retry when the issues do not load", async () => {
    vi.mocked(api.listIssues).mockRejectedValueOnce(new Error("offline"));
    open();
    const alert = await screen.findByRole("alert");
    fireEvent.click(within(alert).getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByText("Title early")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the issues on screen when a history or the subscribers fail", async () => {
    vi.mocked(api.listTimeline).mockImplementation(async (id) => {
      if (id === "early") throw new Error("offline");
      return (TIMELINES[id] ?? []) as never;
    });
    vi.mocked(api.listIssueSubscribers).mockRejectedValue(new Error("offline"));
    vi.mocked(api.listIssueUnread).mockRejectedValue(new Error("offline"));
    open();
    expect(await screen.findByText(/Parte do histórico não carregou/)).toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(5);
    expect([pressed("T-1"), pressed("T-2")]).toEqual(["Não lido", "Não lido"]);
  });

  it("reads every page of open issues", async () => {
    vi.mocked(api.listIssues).mockImplementation(async (params) => {
      const offset = params?.offset ?? 0;
      return { issues: ISSUES.slice(offset, offset + 2), total: ISSUES.length } as never;
    });
    open();
    expect(await screen.findByText("Title odd")).toBeInTheDocument();
    expect(api.listIssues).toHaveBeenCalledTimes(3);
  });
});
