// Instructions Rune half: a port of gui.tsx (Solid + CSS) to Rune's CommonJS and ui.*.
// Server RPC and option behavior stay in index.ts and rpc.ts; this half only draws and calls them.
const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");

declare const task: { wait(seconds: number): Promise<void> };

interface InstructionFile {
  path: string;
  scope: string;
  label: string;
  exists?: boolean;
  enabled?: boolean;
}

interface CapturedSession {
  serverId: string;
  sessionId: string;
  directory: string;
  key: string;
}

interface ViewingState {
  file: InstructionFile;
  content?: string;
}

interface InstructionSection {
  title: string;
  description: string;
  scope: string;
  files: InstructionFile[];
}

const RPC_ID = "rozsazoltan.opencode-instructions";
const DIALOG_ID = "instructions";
const TIMEOUT_S = 15;
const DIALOG_DESCRIPTION =
  "Choose which Markdown files guide this project. Built-in files ship with the plugin; project and global files come from your own directories.";
const SCOPES = [
  {
    scope: "builtin",
    title: "Built-in",
    description: "Shipped with the plugin and available in every project.",
  },
  {
    scope: "project",
    title: "Project",
    description: "From this project's configured sources, .agents/instructions, and .opencode/instructions.",
  },
  {
    scope: "global",
    title: "Global",
    description: "From ~/.config/opencode/instructions and shared by every project.",
  },
];

// Frozen styles are decoded once by the host; each node adds only its own key or handler after them.
const SECTION_TITLE = Object.freeze({ size: 13, weight: "semibold" });
const NOTE = Object.freeze({ size: 12, color: "text-weak", wrap: true });
const ERROR = Object.freeze({ size: 12, color: "status-danger", wrap: true });
const CARD_TITLE = Object.freeze({ size: 12, weight: "medium" });
const CARD = Object.freeze({
  w: "full",
  gap: 12,
  align: "center",
  justify: "between",
  px: 12,
  py: 10,
  border: "border-weak",
  radius: 8,
});
const SECTION = Object.freeze({ w: "full", gap: 10 });
const SECTION_HEAD = Object.freeze({ w: "full", gap: 8, align: "center", justify: "between" });
const CARD_TEXT = Object.freeze({ gap: 2, grow: 1, minW: 0 });
const ACTIONS = Object.freeze({ gap: 4, align: "center" });
const LIST = Object.freeze({ w: "full", gap: 16 });
const BODY = Object.freeze({ w: "full", grow: 1, minH: 0, px: 16, gap: 16, scrollY: true });
const FOOTER = Object.freeze({ w: "full", px: 16, pb: 16, gap: 8, align: "center", justify: "end" });

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") {
    const type = "type" in error && typeof error.type === "string" ? error.type + ": " : "";
    return type + error.message;
  }
  return String(error);
}

function isUnavailable(error: unknown): boolean {
  if (typeof error === "object" && error !== null && "type" in error && error.type === "rpc.unavailable") return true;
  return messageOf(error).includes("RPC is unavailable");
}

function failureOf(res: any): string {
  const json = res && res.json;
  if (json && typeof json.message === "string" && json.message) return json.message;
  if (json && typeof json.error === "string" && json.error) return json.error;
  if (res && typeof res.error === "string" && res.error) return res.error;
  if (res && typeof res.text === "string" && res.text) return res.text.slice(0, 200);
  return "HTTP " + ((res && res.status) || 0);
}

function unavailableResponse(res: any): boolean {
  if (!res || res.ok) return false;
  const json = res.json;
  const text = [
    res.error,
    res.text,
    json && json.message,
    json && json.type,
  ]
    .filter((value) => typeof value === "string")
    .join(" ");
  return res.status === 404 || res.status === 503 || /unavailable/i.test(text);
}

function rpcOutput(res: any): any {
  if (!res || res.ok !== true) throw new Error(failureOf(res));
  const json = res.json;
  if (json && typeof json === "object") {
    if (json.output !== undefined) return json.output;
    if (json.data && typeof json.data === "object" && json.data.output !== undefined) return json.data.output;
    return json;
  }
  throw new Error("Empty server response");
}

module.exports = plugin.defineWindow((ctx: any) => {
  const Dialogs = ctx.GetService("Dialog");
  const Server = ctx.GetService("Server");
  const Sessions = ctx.GetService("Sessions");
  const System = ctx.GetService("System");
  const Links = ctx.GetService("Links");
  const changed = ctx.CreateSignal();

  let files: InstructionFile[] = [];
  let builtin = true;
  let loading = false;
  let failure = "";
  let busy: string | undefined;
  let loaded: CapturedSession | undefined;
  let viewing: ViewingState | undefined;
  let readError = "";
  let request = 0;
  let writeRequest = 0;
  let viewRequest = 0;

  function current(): CapturedSession | undefined {
    const session = Sessions.Routed();
    if (!session || !session.serverId || !session.directory) return undefined;
    return {
      serverId: session.serverId,
      sessionId: session.id,
      directory: session.directory,
      key: session.serverId + ":" + session.id + ":" + session.directory,
    };
  }

  function matches(left: CapturedSession | undefined, right: CapturedSession | undefined): boolean {
    return (
      !!left &&
      !!right &&
      left.serverId === right.serverId &&
      left.sessionId === right.sessionId &&
      left.directory === right.directory
    );
  }

  function rpc(method: string, input: any, captured: CapturedSession): Promise<any> {
    return Server.RpcAsync(RPC_ID, method, input, {
      server: captured.serverId,
      directory: captured.directory,
      timeout: TIMEOUT_S,
    });
  }

  function ready(): boolean {
    const captured = current();
    return !!captured && matches(loaded, captured) && !loading && !failure && !busy;
  }

  function resetState() {
    request++;
    writeRequest++;
    viewRequest++;
    files = [];
    loaded = undefined;
    busy = undefined;
    viewing = undefined;
    readError = "";
    loading = false;
    failure = "";
  }

  async function load(captured = current()) {
    if (captured && !matches(current(), captured)) return;
    const id = ++request;
    if (!captured) {
      files = [];
      loaded = undefined;
      failure = "";
      loading = false;
      changed.Fire();
      return;
    }
    loaded = undefined;
    loading = true;
    failure = "";
    changed.Fire();
    const delays = [250, 500, 1000, 2000, 2000];
    try {
      for (let attempt = 0; ; attempt++) {
        let response;
        try {
          response = await rpc("list", {}, captured);
        } catch (error) {
          if (id !== request || !matches(current(), captured)) return;
          if (!isUnavailable(error) || attempt >= delays.length) throw error;
          await task.wait(delays[attempt] / 1000);
          if (id !== request || !matches(current(), captured)) return;
          continue;
        }
        if (id !== request || !matches(current(), captured)) return;
        if (response.ok) {
          const result = rpcOutput(response);
          files = Array.isArray(result.files) ? result.files : [];
          builtin = result.builtin !== false;
          loaded = captured;
          loading = false;
          failure = "";
          changed.Fire();
          return;
        }
        if (!unavailableResponse(response) || attempt >= delays.length) throw new Error(failureOf(response));
        await task.wait(delays[attempt] / 1000);
        if (id !== request || !matches(current(), captured)) return;
      }
    } catch (error) {
      if (id === request && matches(current(), captured)) {
        loading = false;
        loaded = undefined;
        failure = messageOf(error);
        changed.Fire();
      }
    }
  }

  async function toggle(file: InstructionFile, enabled: boolean): Promise<void> {
    const captured = current();
    if (!captured || !ready()) return;
    const writeID = ++writeRequest;
    busy = file.path;
    failure = "";
    changed.Fire();
    try {
      const result = rpcOutput(await rpc("set", { path: file.path, enabled }, captured));
      if (!matches(current(), captured)) return;
      if (!result.ok) throw new Error("Could not save instruction setting.");
      await load(captured);
    } catch (error) {
      if (matches(current(), captured)) {
        failure = messageOf(error);
        changed.Fire();
      }
    } finally {
      if (writeID === writeRequest) {
        busy = undefined;
        changed.Fire();
      }
    }
  }

  async function toggleBuiltin(enabled: boolean): Promise<void> {
    const captured = current();
    if (!captured || !ready()) return;
    const writeID = ++writeRequest;
    busy = "builtin";
    failure = "";
    changed.Fire();
    try {
      const result = rpcOutput(await rpc("setBuiltin", { enabled }, captured));
      if (!matches(current(), captured)) return;
      if (!result.ok) throw new Error("Could not save instruction setting.");
      await load(captured);
    } catch (error) {
      if (matches(current(), captured)) {
        failure = messageOf(error);
        changed.Fire();
      }
    } finally {
      if (writeID === writeRequest) {
        busy = undefined;
        changed.Fire();
      }
    }
  }

  async function show(file: InstructionFile): Promise<void> {
    const captured = current();
    if (!captured || !matches(loaded, captured)) return;
    const viewID = ++viewRequest;
    readError = "";
    failure = "";
    viewing = { file };
    changed.Fire();
    try {
      const result = rpcOutput(await rpc("read", { path: file.path }, captured));
      if (viewID !== viewRequest || !matches(current(), captured)) return;
      viewing = { file, content: typeof result.content === "string" ? result.content : "" };
      changed.Fire();
    } catch (error) {
      if (viewID !== viewRequest || !matches(current(), captured)) return;
      readError = messageOf(error);
      changed.Fire();
    }
  }

  function backToList() {
    viewRequest++;
    viewing = undefined;
    readError = "";
    changed.Fire();
  }

  function tryOpenPath(path: unknown, captured: CapturedSession, reasonBox: { value: string }): boolean {
    if (typeof path !== "string" || !path) return false;
    try {
      if (System.OpenPath(path)) return true;
    } catch (error) {
      reasonBox.value = messageOf(error);
    }
    try {
      if (Links.Open({ href: path, exact: true, sessionId: captured.sessionId })) return true;
    } catch (error) {
      reasonBox.value = messageOf(error);
    }
    return false;
  }

  async function edit(path: string, captured = current()): Promise<void> {
    if (!captured) return;
    const reasonBox = { value: "" };
    try {
      const result = rpcOutput(await rpc("open", { path }, captured));
      if (result.ok) return;
      if (result.path && tryOpenPath(result.path, captured, reasonBox)) return;
    } catch (error) {
      reasonBox.value = messageOf(error);
    }
    if (tryOpenPath(path, captured, reasonBox)) return;
    if (matches(current(), captured)) {
      failure = reasonBox.value || "Could not open " + path + ".";
      changed.Fire();
    }
  }

  async function remove(file: InstructionFile): Promise<void> {
    const captured = current();
    if (!captured || !ready()) return;
    const confirmed = await Dialogs.ConfirmAsync({
      title: "Delete " + file.label + "?",
      body: file.path + " is deleted from disk. This cannot be undone.",
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!confirmed || !matches(current(), captured)) return;
    const writeID = ++writeRequest;
    busy = file.path;
    failure = "";
    changed.Fire();
    try {
      const result = rpcOutput(await rpc("remove", { path: file.path }, captured));
      if (!matches(current(), captured)) return;
      if (!result.ok) throw new Error("Could not delete instruction file.");
      await load(captured);
    } catch (error) {
      if (matches(current(), captured)) {
        failure = messageOf(error);
        changed.Fire();
      }
    } finally {
      if (writeID === writeRequest) {
        busy = undefined;
        changed.Fire();
      }
    }
  }

  async function create(scope: string): Promise<void> {
    const captured = current();
    if (!captured || !matches(loaded, captured)) return;
    const name = await Dialogs.PromptAsync({
      title: "New instruction file",
      body:
        scope === "global"
          ? "Created in ~/.config/opencode/instructions and shared by every project."
          : "Created in this project's .opencode/instructions directory.",
      placeholder: "file-name",
    });
    if (name === null || name === undefined || !name.trim() || !matches(current(), captured)) return;
    const writeID = ++writeRequest;
    busy = "create";
    failure = "";
    changed.Fire();
    try {
      const result = rpcOutput(await rpc("create", { scope, name }, captured));
      if (!matches(current(), captured)) return;
      await load(captured);
      if (!matches(current(), captured)) return;
      void edit(result.path, captured);
    } catch (error) {
      if (matches(current(), captured)) {
        failure = messageOf(error);
        changed.Fire();
      }
    } finally {
      if (writeID === writeRequest) {
        busy = undefined;
        changed.Fire();
      }
    }
  }

  function openDialog() {
    resetState();
    Dialogs.Open(DIALOG_ID);
    changed.Fire();
    void load();
  }

  function closeDialog() {
    viewRequest++;
    viewing = undefined;
    readError = "";
    Dialogs.Close();
    changed.Fire();
  }

  function dismissDialog() {
    viewRequest++;
    viewing = undefined;
    readError = "";
    changed.Fire();
  }

  function renderFileRow(file: InstructionFile): any {
    const title = file.label + (file.exists ? "" : " \u00b7 missing");
    const controls = [
      ui.button({
        key: "show",
        text: "Show",
        variant: "ghost",
        size: "small",
        disabled: !file.exists || !ready(),
        onPress: () => void show(file),
      }),
    ];
    if (file.scope !== "builtin") {
      controls.push(
        ui.iconButton({
          key: "edit",
          icon: "pencil-line",
          label: "Edit",
          help: "Edit file",
          size: "small",
          disabled: !file.exists || !ready(),
          onPress: () => void edit(file.path),
        }),
      );
      controls.push(
        ui.iconButton({
          key: "delete",
          icon: "trash",
          label: "Delete",
          help: "Delete file",
          variant: "ghost",
          size: "small",
          disabled: !file.exists || !ready(),
          onPress: () => void remove(file),
        }),
      );
    }
    controls.push(
      ui.switch({
        key: "enabled",
        label: file.label,
        checked: file.enabled,
        disabled: !ready() || (file.scope === "builtin" && !builtin),
        onChange: (event: { checked: boolean }) => void toggle(file, event.checked),
      }),
    );
    return ui.settingsRow(
      {
        key: file.scope + ":" + file.path,
        id: "instruction-" + file.scope + "-" + file.path,
        title,
      },
      ui.row(ACTIONS, { key: "actions" }, controls),
    );
  }

  function renderSection(group: InstructionSection): any {
    const children = [
      ui.row(SECTION_HEAD, { key: "head" }, [
        ui.text(group.title, SECTION_TITLE, { key: "title" }),
        group.scope === "builtin"
          ? ui.box({ key: "no-create" })
          : ui.iconButton({
              key: "create",
              icon: "plus",
              label: "New instruction file",
              help: "New instruction file",
              size: "small",
              disabled: !ready(),
              onPress: () => void create(group.scope),
            }),
      ]),
      ui.divider({ key: "rule" }),
      ui.text(group.description, NOTE, { key: "description" }),
    ];
    if (group.scope === "builtin") {
      children.push(
        ui.row(CARD, { key: "builtin-card" }, [
          ui.col(CARD_TEXT, { key: "builtin-text" }, [
            ui.text("Use built-in instructions", CARD_TITLE, { key: "title" }),
            ui.text("Turn off to exclude every built-in file from the model context.", NOTE, { key: "note" }),
          ]),
          ui.switch({
            key: "builtin-switch",
            label: "Use built-in instructions",
            checked: builtin,
            disabled: !ready(),
            onChange: (event: { checked: boolean }) => void toggleBuiltin(event.checked),
          }),
        ]),
      );
    }
    if (group.files.length > 0) {
      children.push(
        ui.settingsList(
          { key: "files", catalog: true },
          group.files.map((file) => renderFileRow(file)),
        ),
      );
    } else {
      children.push(ui.text("No files in this section yet.", NOTE, { key: "empty" }));
    }
    return ui.col(SECTION, { key: "section-" + group.scope }, children);
  }

  function renderList(view: any): any[] {
    const body = [];
    if (failure) body.push(ui.text(failure, ERROR, { key: "failure", role: "alert" }));
    if (loading) body.push(ui.text("Loading instruction files\u2026", NOTE, { key: "loading", role: "status" }));
    if (!loading && !failure) {
      const listChildren = SCOPES.map((entry) =>
        renderSection({
          ...entry,
          files: files.filter((file) => file.scope === entry.scope),
        }),
      );
      body.push(ui.col(LIST, { key: "list" }, listChildren));
    }
    return body;
  }

  function renderPreview(view: any): any[] {
    if (readError) return [ui.text(readError, ERROR, { key: "read-error", role: "alert" })];
    if (!viewing || viewing.content === undefined) {
      return [ui.text("Loading\u2026", NOTE, { key: "read-loading", role: "status" })];
    }
    return [
      ui.col({ key: "preview", w: "full" }, [
        ui.markdown({ key: "markdown", source: viewing.content, size: "normal" }),
      ]),
    ];
  }

  function renderDialog(view: any): any {
    return view.Memo("instructions-dialog", changed.Version(), () => {
      const viewingFile = viewing !== undefined;
      const bodyChildren = viewingFile ? renderPreview(view) : renderList(view);
      const footerChildren = [];
      if (viewingFile) {
        footerChildren.push(
          ui.button({
            key: "back",
            text: "Back",
            variant: "ghost",
            size: "small",
            onPress: backToList,
          }),
        );
      }
      footerChildren.push(
        ui.button({
          key: "close",
          text: "Close",
          size: "small",
          onPress: closeDialog,
        }),
      );
      return ui.frame(
        {
          key: "instructions-root",
          w: "full",
          h: "full",
          focusReturn: "instructions-trigger",
        },
        [
          ui.dialogHeader({
            key: "header",
            title: viewingFile && viewing ? viewing.file.label : "Instruction files",
            description: viewingFile ? undefined : DIALOG_DESCRIPTION,
          }),
          ui.col(BODY, { key: "body" }, bodyChildren),
          ui.row(FOOTER, { key: "footer" }, footerChildren),
        ],
      );
    });
  }

  ctx.AddDialog({
    id: DIALOG_ID,
    title: "Instruction files",
    size: "large",
    render: renderDialog,
    onDismiss: dismissDialog,
  });

  ctx.AddSlot({
    id: "instructions-trigger",
    at: "session.header",
    order: 11,
    render: (view: any, props: any) => {
      const session = Sessions.Get(props.sessionId || "") || Sessions.Routed();
      if (session == null) return undefined;
      const version = session.serverId + ":" + session.id;
      return view.Memo("instructions-trigger", version, () =>
        ui.iconButton({
          key: "instructions-trigger",
          icon: "open-file",
          label: "Instructions",
          help: "Instructions",
          variant: "ghost",
          size: "small",
          onPress: openDialog,
        }),
      );
    },
  });

  Sessions.RoutedChanged.Connect(() => {
    const wasOpen = Dialogs.IsOpen(DIALOG_ID);
    resetState();
    changed.Fire();
    if (!wasOpen) return;
    const captured = current();
    void load(captured);
  });

  const captured = current();
  if (captured) void load(captured);
});
