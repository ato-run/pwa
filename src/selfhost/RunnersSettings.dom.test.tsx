// @vitest-environment jsdom
//
// Settings -> 実行環境 for the host administrator, in the language its owner
// reads. The list is one compact row per Runner; one Runner's screen carries
// the runs, the connection facts, the capabilities, and the operations whose
// dialogs name exactly what they affect. Nothing here is reachable by a person
// who is not an administrator of the installation.
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RunnersApiClient, type RunnerDevice, type RunnerRun, type RunnerUsage } from "@/api/runnersClient";
import type { AccountController } from "@/app/account/useAccountController";
import { coreExtensions } from "@/app/extensions/core";
import { installExtensions } from "@/app/extensions/registry";
import type { AccountAuthState } from "@/auth/accountTypes";
import { applyMyAppsList, resetMyAppsStoreForTests } from "@/components/personal-apps/myAppsStore";
import type { PersonalApp } from "@/components/personal-apps/types";
import SettingsIndex from "@/components/SettingsIndex";
import { SETTINGS_SECTION_META } from "@/components/settingsSections";
import en from "@/i18n/locales/en.json";
import ja from "@/i18n/locales/ja.json";
import { setLocale } from "@/i18n/locale";
import RunnerDetailPage from "./RunnerDetailPage";
import RunnersSettingsPage from "./RunnersSettingsPage";
import { selfhostExtensions } from "./SelfhostApp";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BASE = "https://api.test.run";
const RUNNER_ID = "01RUNNER";
const OFFLINE_ID = "02OFFLINE";
const REVOKED_ID = "03REVOKED";

const ADMIN_STATE: AccountAuthState = {
  status: "signed_in",
  session: {
    user: { id: "u_admin", email: "admin@example.invalid", is_admin: true },
    expiresAt: null,
  },
};
const MEMBER_STATE: AccountAuthState = {
  status: "signed_in",
  session: {
    user: { id: "u_member", email: "member@example.invalid", is_admin: false },
    expiresAt: null,
  },
};

function runner(overrides: Partial<RunnerDevice> = {}): RunnerDevice {
  return {
    id: RUNNER_ID,
    display_name: "Connected Runner (PC261M)",
    kind: "connected_runner",
    management_kind: "user_managed",
    os: "linux",
    arch: "x86_64",
    capabilities: ["runtime_feature=python", "execution_abi=v1"],
    public_base_url: null,
    status: "active",
    online: true,
    last_seen_at: "2026-11-22T10:00:00.000Z",
    created_at: "2026-11-01T00:00:00.000Z",
    agent_version: "0.1.2",
    update_requested_version: null,
    update_available: false,
    ...overrides,
  };
}

function usage(overrides: Partial<RunnerUsage> = {}): RunnerUsage {
  return {
    drained_at: null,
    active_leases: 2,
    surface: "remote",
    management_kind: "user_managed",
    ...overrides,
  };
}

function run(overrides: Partial<RunnerRun> = {}): RunnerRun {
  return {
    run_id: "run_1",
    instance_id: "cinst_1",
    display_name: "mail-7",
    state: "running",
    started_at: "2026-11-22T09:00:00.000Z",
    runtime_policy: "always_on",
    own: true,
    ...overrides,
  };
}

function libraryApp(overrides: Partial<PersonalApp> = {}): PersonalApp {
  return {
    instance_id: "cinst_1",
    compute_id: "cmp_1",
    schema_id: "csch_1",
    display_name: "Ato Mail",
    default_display_name: "Ato Mail",
    icon_color: null,
    icon_glyph: "AM",
    icon_image_path: null,
    listing_icon_url: null,
    role: "owner",
    origin_kind: "local_upload",
    origin_key: null,
    host_slug: "mail",
    app_url: "https://mail.example.invalid/",
    status: "active",
    created_at: "2026-11-01T00:00:00.000Z",
    updated_at: "2026-11-01T00:00:00.000Z",
    ...overrides,
  };
}

interface ApiOptions {
  runners?: RunnerDevice[];
  usage?: Record<string, RunnerUsage>;
  /** Per-Runner runs; \"404\" is an API that predates the route. */
  runs?: Record<string, RunnerRun[] | "404">;
}

/** A real client over a fake API, so the screens are exercised end to end. */
function fakeApi(options: ApiOptions = {}): {
  client: RunnersApiClient;
  calls: string[];
} {
  const calls: string[] = [];
  const runners = options.runners ?? [runner()];
  const usages: Record<string, RunnerUsage> = {
    [RUNNER_ID]: usage(),
    ...options.usage,
  };
  const runsByRunner = options.runs ?? { [RUNNER_ID]: [] };
  const reply = (status: number, body: unknown) =>
    ({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) }) as Response;
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const path = url.slice(url.indexOf("/v1/"));
    calls.push(method + " " + path);
    const notFound = () => reply(404, { error: "not_found", message: "Endpoint not found" });
    if (path === "/v1/runners") return reply(200, { runners });
    if (path === "/v1/runners/attach-enrollments") {
      return reply(201, {
        enrollment_id: "enr_1",
        enrollment_token: "ato_enr_once",
        expires_at: "2026-11-22T11:00:00.000Z",
      });
    }
    let match = /^\/v1\/runners\/([^/]+)\/runs$/.exec(path);
    if (match) {
      const value = runsByRunner[decodeURIComponent(match[1])];
      if (value === undefined || value === "404") return notFound();
      return reply(200, { runs: value });
    }
    match = /^\/v1\/runners\/([^/]+)\/usage$/.exec(path);
    if (match) {
      const value = usages[decodeURIComponent(match[1])];
      return value ? reply(200, value) : notFound();
    }
    match = /^\/v1\/runners\/([^/]+)\/usage\/(drain|undrain|stop)$/.exec(path);
    if (match) {
      const id = decodeURIComponent(match[1]);
      if (match[2] === "stop") {
        return reply(200, {
          ok: true,
          stop_requested: usages[id]?.active_leases ?? 0,
          lease_ids: ["lease_1"],
          not_stoppable: 0,
        });
      }
      const next: RunnerUsage = {
        ...(usages[id] ?? usage()),
        drained_at: match[2] === "drain" ? "2026-11-22T10:30:00.000Z" : null,
      };
      usages[id] = next;
      return reply(200, next);
    }
    match = /^\/v1\/runners\/([^/]+)\/(revoke|archive|update)$/.exec(path);
    if (match) {
      const id = decodeURIComponent(match[1]);
      const target = runners.find((item) => item.id === id) ?? runner();
      if (match[2] === "update") return reply(200, { minimum_version: "0.2.0" });
      if (match[2] === "archive") {
        return reply(200, { ok: true, runner: { ...target, archived_at: "2026-11-22T10:40:00.000Z" } });
      }
      return reply(200, {
        ok: true,
        runner: { ...target, status: "revoked", online: false },
      });
    }
    return notFound();
  });
  return {
    client: new RunnersApiClient({ baseUrl: BASE, fetchImpl }),
    calls,
  };
}

const writeText = vi.fn(async () => {});

let container: HTMLDivElement;
let root: Root | null = null;

beforeEach(async () => {
  container = document.createElement("div");
  document.body.appendChild(container);
  writeText.mockClear();
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  await setLocale("ja", false);
  resetMyAppsStoreForTests();
  installExtensions(coreExtensions);
});

afterEach(async () => {
  await act(async () => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  resetMyAppsStoreForTests();
  await setLocale("en", false);
  vi.restoreAllMocks();
});

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

async function waitFor(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error("timed out waiting for the screen");
    await flush();
  }
}

async function mount(element: ReactNode): Promise<void> {
  await act(async () => {
    root = createRoot(container);
    root.render(element);
  });
  await flush();
}

function text(): string {
  return container.textContent ?? "";
}

function button(label: string): HTMLButtonElement {
  return buttonIn(container, label);
}

function buttonIn(scope: ParentNode, label: string): HTMLButtonElement {
  const found = Array.from(scope.querySelectorAll("button")).find(
    (element) => element.textContent?.trim() === label,
  );
  if (!found) throw new Error("no button " + label);
  return found as HTMLButtonElement;
}

function byLabel(label: string): HTMLButtonElement {
  const found = container.querySelector<HTMLButtonElement>('[aria-label="' + label + '"]');
  if (!found) throw new Error("no control labelled " + label);
  return found;
}

function runnerRow(id: string): HTMLElement {
  const found = container.querySelector<HTMLElement>('[data-runner="' + id + '"]');
  if (!found) throw new Error("no runner row " + id);
  return found;
}

function runRow(id: string): HTMLElement {
  const found = container.querySelector<HTMLElement>('[data-run="' + id + '"]');
  if (!found) throw new Error("no run row " + id);
  return found;
}

function openDialog(): HTMLDialogElement {
  const found = container.querySelector<HTMLDialogElement>("dialog");
  if (!found) throw new Error("no dialog");
  return found;
}

async function click(element: Element): Promise<void> {
  await act(async () => {
    (element as HTMLElement).click();
  });
  await flush();
}


describe("execution environments — the list", () => {
  it("names the section and translates its one line, the way the host's owner reads it", () => {
    expect(SETTINGS_SECTION_META.runners.title).toBe("Execution environments");
    expect(SETTINGS_SECTION_META.runners.desc).toBe(
      "Manage the runners that host your apps.",
    );
    expect(ja["Execution environments"]).toBe("実行環境");
    expect(ja["Manage the runners that host your apps."]).toBe(
      "アプリを実行するRunnerを管理",
    );
    expect(ja["Online"]).toBe("オンライン");
    expect(ja["running"]).toBe("実行中");
    expect(ja["Running apps"]).toBe("実行中のアプリ");
    expect(ja["Connection details"]).toBe("接続情報");
    expect(ja["Capabilities"]).toBe("対応機能");
    expect(ja["Another account’s app"]).toBe("ほかのアカウントのアプリ");
    expect(ja["No apps are running on this runner."]).toBe(
      "このRunnerで動いているアプリはありません",
    );
    expect(ja["Stop assigning new apps"]).toBe(
      "新しいアプリの割り当てを停止",
    );
    expect(ja["Stop every app on this runner"]).toBe(
      "このRunnerのアプリをすべて停止",
    );
    expect(ja["Unregister runner"]).toBe("Runnerの登録を解除");
    // English is the source catalogue, not a second translation.
    expect(en["Execution environments"]).toBe("Execution environments");
    expect(Object.keys(ja).length).toBe(Object.keys(en).length);
  });

  it("draws one compact row per Runner: name, status, platform and running count", async () => {
    const { client } = fakeApi({
      runners: [
        runner(),
        runner({
          id: OFFLINE_ID,
          display_name: "Build box",
          online: false,
          last_seen_at: "2026-11-20T00:00:00.000Z",
        }),
        runner({
          id: REVOKED_ID,
          display_name: "Connected Runner (OLD)",
          status: "revoked",
          online: false,
        }),
      ],
      usage: {
        [RUNNER_ID]: usage({ surface: "remote", active_leases: 2 }),
        [OFFLINE_ID]: usage({ surface: "local", active_leases: 0 }),
      },
    });
    const navigate = vi.fn();
    await mount(<RunnersSettingsPage navigate={navigate} client={client} />);
    await waitFor(() => text().includes("PC261M"));

    // The heading and its one line, with the enrollment flow on the right.
    expect(text()).toContain("実行環境");
    expect(text()).toContain("アプリを実行するRunnerを管理");
    expect(button("Runnerを追加")).toBeTruthy();

    const active = runnerRow(RUNNER_ID);
    expect(active.textContent).toContain("PC261M");
    expect(active.textContent).not.toContain("Connected Runner (");
    expect(active.textContent).toContain("オンライン");
    expect(active.textContent).toContain("Linux · x86_64 · リモート");
    // The count sits above the word 実行中.
    expect(active.textContent).toContain("2");
    expect(active.textContent).toContain("実行中");

    expect(runnerRow(OFFLINE_ID).textContent).toContain("Build box");
    expect(runnerRow(OFFLINE_ID).textContent).toContain("オフライン");
    expect(runnerRow(OFFLINE_ID).textContent).toContain(
      "Linux · x86_64 · ローカル",
    );

    // No capability strings and no per-Runner action buttons in the list.
    expect(text()).not.toContain("runtime_feature");
    expect(text()).not.toContain("execution_abi");
    expect(active.querySelectorAll("button")).toHaveLength(0);
    expect(text()).not.toContain("新しいアプリの割り当てを停止");
    expect(text()).not.toContain("Runnerの登録を解除");

    // Revoked devices stay behind their toggle.
    expect(text()).not.toContain("OLD");
    await click(button("取り消されたものを表示 (1)"));
    await waitFor(() => text().includes("OLD"));
    expect(runnerRow(REVOKED_ID).textContent).toContain("取り消されました");
  });

  it("opens the existing enrollment-code flow from the heading's button", async () => {
    const { client } = fakeApi();
    await mount(<RunnersSettingsPage navigate={vi.fn()} client={client} />);
    await waitFor(() => text().includes("PC261M"));
    // The guide is collapsed while devices exist; the button opens it, and the
    // guide's own mint button is the existing enrollment flow.
    expect(text()).not.toContain("登録コードを作成");
    await click(button("Runnerを追加"));
    await waitFor(() => text().includes("登録コードを作成"));
    expect(text()).toContain("Runnerを追加");
  });

  it("opens one Runner's screen from its row", async () => {
    const { client } = fakeApi();
    const navigate = vi.fn();
    await mount(<RunnersSettingsPage navigate={navigate} client={client} />);
    await waitFor(() => text().includes("PC261M"));

    await click(runnerRow(RUNNER_ID));
    expect(navigate).toHaveBeenCalledWith("/settings/runners/01RUNNER");
  });

  it("shows no count or reachability for a Runner whose usage cannot be read", async () => {
    // An explicit 404 for the usage read: the list is still drawn, without a
    // count or a reachability word the server never sent.
    const failing = new RunnersApiClient({
      baseUrl: BASE,
      fetchImpl: vi.fn(async (input: RequestInfo | URL) => {
        const path = String(input).slice(String(input).indexOf("/v1/"));
        if (path === "/v1/runners") {
          return {
            ok: true,
            status: 200,
            json: async () => ({ runners: [runner({ display_name: "Build box" })] }),
          } as Response;
        }
        return {
          ok: false,
          status: 404,
          json: async () => ({ error: "not_found", message: "Endpoint not found" }),
        } as Response;
      }),
    });
    await mount(<RunnersSettingsPage navigate={vi.fn()} client={failing} />);
    await waitFor(() => text().includes("Build box"));
    expect(text()).toContain("Linux · x86_64");
    expect(text()).toContain("オンライン");
    expect(text()).not.toContain("リモート");
    expect(text()).not.toContain("ローカル");
    expect(text()).not.toContain("実行中");
  });
});

describe("execution environments — one Runner", () => {
  const RUNS: RunnerRun[] = [
    run(),
    run({
      run_id: "run_other",
      instance_id: "cinst_other",
      display_name: "someone else's app",
      own: false,
    }),
  ];

  async function mountDetail(
    options: ApiOptions = { runs: { [RUNNER_ID]: RUNS } },
    runnerId = RUNNER_ID,
  ): Promise<{ calls: string[]; navigate: ReturnType<typeof vi.fn> }> {
    applyMyAppsList([libraryApp()]);
    const { client, calls } = fakeApi(options);
    const navigate = vi.fn();
    await mount(
      <RunnerDetailPage runnerId={runnerId} navigate={navigate} client={client} />,
    );
    await waitFor(
      () =>
        container.querySelector(".runner-detail-bar") !== null ||
        text().includes("Runnerが見つかりません"),
    );
    return { calls, navigate };
  }

  it("shows the running apps with the Library's name, icon, state, policy and open flow", async () => {
    await mountDetail();

    // Header: the device's own name, its status and platform.
    expect(container.querySelector("h1")?.textContent).toBe("PC261M");
    expect(text()).toContain("オンライン · Linux x86_64");
    // The runs tab is the default one.
    expect(buttonIn(container, "実行中のアプリ").getAttribute("aria-selected")).toBe("true");

    const owned = runRow("run_1");
    expect(owned.textContent).toContain("Ato Mail");
    expect(owned.textContent).not.toContain("mail-7");
    expect(owned.textContent).toContain("実行中");
    expect(owned.textContent).toContain("常駐");

    // The Library's own open: a same-origin POST form in a new tab.
    const form = owned.querySelector("form")!;
    expect(form.getAttribute("method")?.toLowerCase()).toBe("post");
    expect(form.getAttribute("action")).toBe(
      "/v1/selfhost/surfaces/cinst_1/open",
    );
    expect(form.getAttribute("target")).toBe("_blank");
    expect(form.getAttribute("rel")).toBe("noopener");

    // And a link to the app's own details page.
    const details = owned.querySelector("a")!;
    expect(details.getAttribute("href")).toContain("detail=instance%3Acinst_1");

    // Another account's run is named as such and offers nothing.
    const other = runRow("run_other");
    expect(other.textContent).toContain("ほかのアカウントのアプリ");
    expect(other.textContent).not.toContain("someone else's app");
    expect(other.querySelector("form")).toBeNull();
    expect(other.querySelector("a")).toBeNull();
  });

  it("offers a way back to the list", async () => {
    const { navigate } = await mountDetail();
    await click(button("実行環境"));
    expect(navigate).toHaveBeenCalledWith("/settings/runners");
  });

  it("reads the connection facts and the capability groups on their own tabs", async () => {
    await mountDetail({ runs: { [RUNNER_ID]: RUNS }, usage: { [RUNNER_ID]: usage({ surface: "local", drained_at: "2026-11-22T10:00:00.000Z" }) } });

    await click(button("接続情報"));
    expect(text()).toContain("ローカル");
    expect(text()).toContain("ato v0.1.2");
    expect(text()).toContain("コネクテッドランナー");
    expect(text()).toContain("新しいアプリの割り当て");
    expect(text()).toContain("停止中");
    expect(text()).toContain(RUNNER_ID);
    await click(button("コピー"));
    expect(writeText).toHaveBeenCalledWith(RUNNER_ID);

    await click(button("対応機能"));
    expect(text()).toContain("runtime_feature");
    expect(text()).toContain("python");
    expect(text()).toContain("execution_abi");
    expect(text()).toContain("v1");
  });

  it("falls back to the /usage count when the runs route is older than this screen", async () => {
    await mountDetail({
      runs: { [RUNNER_ID]: "404" },
      usage: { [RUNNER_ID]: usage({ active_leases: 2 }) },
    });
    await waitFor(() => text().includes("実行中のアプリ: 2"));
    expect(text()).not.toContain("読み込めませんでした");
  });

  it("says so when the Runner is not one of this account's", async () => {
    applyMyAppsList([libraryApp()]);
    const { client } = fakeApi({ runners: [runner()] });
    await mount(
      <RunnerDetailPage
        runnerId="99MISSING"
        navigate={vi.fn()}
        client={client}
      />,
    );
    await waitFor(() => text().includes("Runnerが見つかりません"));
    expect(container.querySelector("h1")?.textContent).toBe("実行環境");
  });

  it("keeps the operations in the header menu", async () => {
    const { calls } = await mountDetail();
    expect(byLabel("Runnerの操作")).toBeTruthy();
    expect(text()).not.toContain("新しいアプリの割り当てを停止");
    expect(text()).not.toContain("runtime_feature");
    await click(byLabel("Runnerの操作"));
    expect(text()).toContain("新しいアプリの割り当てを停止");
    expect(text()).toContain("このRunnerのアプリをすべて停止");
    expect(text()).toContain("Runnerの登録を解除");
    expect(text()).not.toContain("更新を要求");
    // Opening the menu calls nothing; the page has only read.
    expect(calls.filter((call) => call.startsWith("POST"))).toEqual([]);
  });
});

describe("execution environments — operations", () => {
  async function mountDetail(options: ApiOptions = {}, runnerId = RUNNER_ID) {
    applyMyAppsList([libraryApp()]);
    const { client, calls } = fakeApi({
      runs: { [RUNNER_ID]: [run()] },
      ...options,
    });
    const navigate = vi.fn();
    await mount(
      <RunnerDetailPage runnerId={runnerId} navigate={navigate} client={client} />,
    );
    await waitFor(
      () =>
        container.querySelector(".runner-detail-bar") !== null ||
        text().includes("Runnerが見つかりません"),
    );
    return { calls, navigate };
  }

  async function openMenu(): Promise<void> {
    await click(byLabel("Runnerの操作"));
  }

  it("stops new assignments only after the dialog is confirmed, and says what keeps running", async () => {
    const { calls } = await mountDetail();
    await openMenu();
    await click(button("新しいアプリの割り当てを停止"));

    const drain = openDialog();
    expect(drain.textContent).toContain(
      "実行中のアプリはそのまま動き続けます。",
    );
    expect(calls).not.toContain("POST /v1/runners/01RUNNER/usage/drain");

    // Cancelling calls nothing.
    await click(buttonIn(drain, "キャンセル"));
    expect(container.querySelector("dialog")).toBeNull();
    expect(calls).not.toContain("POST /v1/runners/01RUNNER/usage/drain");

    await openMenu();
    await click(button("新しいアプリの割り当てを停止"));
    await click(buttonIn(openDialog(), "割り当てを停止"));
    await waitFor(() => calls.includes("POST /v1/runners/01RUNNER/usage/drain"));
    expect(text()).toContain("このRunnerには新しいアプリが割り当てられなくなります。");
  });

  it("names every running app before stopping them all", async () => {
    const { calls } = await mountDetail({
      usage: { [RUNNER_ID]: usage({ active_leases: 1 }) },
    });
    await openMenu();
    await click(button("このRunnerのアプリをすべて停止"));

    const stop = openDialog();
    expect(stop.textContent).toContain("Ato Mail");
    expect(stop.textContent).toContain(
      "常駐のアプリは、ポリシーによって再び起動される場合があります。",
    );
    expect(calls).not.toContain("POST /v1/runners/01RUNNER/usage/stop");

    await click(buttonIn(stop, "アプリを停止"));
    await waitFor(() => calls.includes("POST /v1/runners/01RUNNER/usage/stop"));
    expect(text()).toContain("1 個のアプリに停止を要求しました。");
  });

  it("warns that unregistering ends the connection and stops its apps", async () => {
    const { calls } = await mountDetail();
    await openMenu();
    await click(button("Runnerの登録を解除"));

    const revoke = openDialog();
    expect(revoke.textContent).toContain(
      "このデバイスは接続できなくなり、再度登録する必要があります。",
    );
    expect(revoke.textContent).toContain("実行中のアプリは停止します。");
    expect(calls).not.toContain("POST /v1/runners/01RUNNER/revoke");

    await click(buttonIn(revoke, "登録を解除"));
    await waitFor(() => calls.includes("POST /v1/runners/01RUNNER/revoke"));
    expect(text()).toContain("Runnerの登録を解除しました。");
  });

  it("requests an update without a destructive confirmation", async () => {
    const { calls } = await mountDetail({
      runners: [runner({ update_available: true })],
    });
    await openMenu();
    await click(button("更新を要求"));
    await waitFor(() => calls.includes("POST /v1/runners/01RUNNER/update"));
    expect(container.querySelector("dialog")).toBeNull();
  });

  it("archives a revoked Runner and returns to the list", async () => {
    const revoked = runner({
      id: REVOKED_ID,
      display_name: "Connected Runner (OLD)",
      status: "revoked",
      online: false,
    });
    const { calls, navigate } = await mountDetail(
      { runners: [runner(), revoked] },
      REVOKED_ID,
    );
    await waitFor(() => text().includes("OLD"));
    await openMenu();
    await click(button("アーカイブ"));
    await waitFor(() => calls.includes("POST /v1/runners/03REVOKED/archive"));
    expect(navigate).toHaveBeenCalledWith("/settings/runners", {
      replace: true,
    });
  });
});

describe("execution environments — who reaches it", () => {
  function settingsRoute(
    route: string,
    accountState: AccountAuthState,
  ): { element: ReactNode; navigate: ReturnType<typeof vi.fn> } | null {
    const navigate = vi.fn();
    const account = { accountState } as unknown as AccountController;
    for (const matcher of selfhostExtensions([]).routes ?? []) {
      const element = matcher({
        route,
        navigate,
        addSource: null,
        homeView: "split",
        discoveryState: null,
        account,
      });
      if (element !== undefined) return { element, navigate };
    }
    return null;
  }

  it("offers the section in an administrator's settings only", async () => {
    installExtensions(coreExtensions, selfhostExtensions([]));
    const renderIndex = async (accountState: AccountAuthState) => {
      await mount(
        <SettingsIndex
          accountState={accountState}
          onAccountSignIn={async () => ({ kind: "redirect" } as never)}
          onAccountSignOut={() => {}}
          onAccountSignedIn={() => {}}
          onOpenSection={() => {}}
        />,
      );
      await flush();
    };

    await renderIndex(MEMBER_STATE);
    expect(text()).not.toContain("実行環境");
    await act(async () => root?.unmount());
    container.innerHTML = "";
    root = null;

    await renderIndex(ADMIN_STATE);
    expect(text()).toContain("実行環境");
    expect(text()).toContain("アプリを実行するRunnerを管理");
  });

  it("moves an administrator's old /runners address into those settings", async () => {
    const found = settingsRoute("/runners", ADMIN_STATE);
    expect(found).not.toBeNull();
    await mount(found!.element);
    await waitFor(() => found!.navigate.mock.calls.length > 0);
    expect(found!.navigate).toHaveBeenCalledWith("/settings/runners", {
      replace: true,
    });
  });

  it("shows no Runner list to a person who is not an administrator", async () => {
    const found = settingsRoute("/runners", MEMBER_STATE);
    expect(found).not.toBeNull();
    await mount(found!.element);
    expect(text()).toContain(
      "このインストールのRunnerは管理者が管理しています。",
    );
    expect(text()).not.toContain("Runnerを追加");
    expect(text()).not.toContain("PC261M");
  });

  it("does not route a non-administrator to the Runner settings pages", () => {
    expect(settingsRoute("/settings/runners", MEMBER_STATE)).toBeNull();
    expect(settingsRoute("/settings/runners/01RUNNER", MEMBER_STATE)).toBeNull();
  });

  it("routes an administrator to the list and to one Runner", () => {
    const list = settingsRoute("/settings/runners", ADMIN_STATE);
    expect(list).not.toBeNull();
    expect((list!.element as unknown as { type: unknown }).type).toBe(
      RunnersSettingsPage,
    );
    const detail = settingsRoute("/settings/runners/01RUNNER", ADMIN_STATE);
    expect(detail).not.toBeNull();
    expect((detail!.element as unknown as { type: unknown }).type).toBe(
      RunnerDetailPage,
    );
  });
});

