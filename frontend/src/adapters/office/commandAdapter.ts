/**
 * Hanabok Office — 공통 편집 명령 계층 (Command Adapter)
 * BetterOffice(DOCX/XLSX/PPTX) 및 rhwp(HWP/HWPX)의 내부 데이터 구조와
 * 상위 UI(리본 메뉴, 툴바, AI 사이드바)를 분리한다.
 */

export interface CommandState {
  enabled: boolean;
  active?: boolean;
  label?: string;
}

export interface EditorSelectionSnapshot {
  kind: "text" | "cell" | "slide" | "field" | "none";
  summary?: string;
}

export interface CommandAdapterCapabilities {
  engine: "rhwp" | "betteroffice-docx" | "betteroffice-xlsx" | "betteroffice-pptx";
  supportsUndoRedo: boolean;
  supportsCommandStore: boolean;
  supportsStructuredExport: boolean;
  supportsContentControlsOrFields: boolean;
  supportsProposals: boolean;
}

export interface ChurchOfficeCommandAdapter {
  execute(commandId: string, args?: unknown): Promise<boolean>;
  canExecute(commandId: string, args?: unknown): boolean;
  getCommandState(commandId: string, args?: unknown): CommandState;
  getSelection(): EditorSelectionSnapshot;
  getCapabilities(): CommandAdapterCapabilities;
  subscribe(listener: () => void): () => void;
  undo(): Promise<boolean>;
  redo(): Promise<boolean>;
}

/**
 * BetterOffice 공식 command store(api.commands)를 ChurchOfficeCommandAdapter로 감싼다.
 */
export function createBetterOfficeCommandAdapter(
  engine: "betteroffice-docx" | "betteroffice-xlsx" | "betteroffice-pptx",
  commandStore: {
    execute?: (id: string, payload?: unknown) => Promise<unknown> | unknown;
    getState: (id: string, args?: unknown) => { enabled: boolean; active?: boolean | "mixed" };
    subscribe?: (listener: () => void) => () => void;
  } | null
): ChurchOfficeCommandAdapter {
  return {
    async execute(commandId: string, args?: unknown): Promise<boolean> {
      if (!commandStore?.execute || !this.canExecute(commandId, args)) return false;
      try {
        const result = await commandStore.execute(commandId, args ?? null);
        return Boolean(result && typeof result === "object" && "ok" in result && result.ok);
      } catch {
        return false;
      }
    },
    canExecute(commandId: string, args?: unknown): boolean {
      return this.getCommandState(commandId, args).enabled;
    },
    getCommandState(commandId: string, args?: unknown): CommandState {
      try {
        const state = commandStore?.getState(commandId, args ?? null);
        return { enabled: state?.enabled === true, active: state?.active === true };
      } catch {
        return { enabled: false };
      }
    },
    getSelection(): EditorSelectionSnapshot {
      return {
        kind:
          engine === "betteroffice-xlsx"
            ? "cell"
            : engine === "betteroffice-pptx"
            ? "slide"
            : "text",
      };
    },
    getCapabilities(): CommandAdapterCapabilities {
      return {
        engine,
        supportsUndoRedo: Boolean(commandStore?.execute),
        supportsCommandStore: Boolean(commandStore),
        supportsStructuredExport: true,
        supportsContentControlsOrFields: engine === "betteroffice-docx",
        supportsProposals: true,
      };
    },
    subscribe(listener: () => void): () => void {
      if (commandStore?.subscribe) {
        return commandStore.subscribe(listener);
      }
      return () => {};
    },
    async undo(): Promise<boolean> {
      return this.execute("undo");
    },
    async redo(): Promise<boolean> {
      return this.execute("redo");
    },
  };
}
