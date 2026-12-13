/**
 * Church Office — 공통 편집 명령 계층 (Command Adapter)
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
  canExecute(commandId: string): boolean;
  getCommandState(commandId: string): CommandState;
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
    canExecute?: (id: string) => boolean;
    subscribe?: (listener: () => void) => () => void;
  } | null
): ChurchOfficeCommandAdapter {
  return {
    async execute(commandId: string, args?: unknown): Promise<boolean> {
      if (!commandStore?.execute) return false;
      try {
        await commandStore.execute(commandId, args ?? null);
        return true;
      } catch {
        return false;
      }
    },
    canExecute(commandId: string): boolean {
      if (!commandStore?.canExecute) return Boolean(commandStore?.execute);
      try {
        return Boolean(commandStore.canExecute(commandId));
      } catch {
        return false;
      }
    },
    getCommandState(commandId: string): CommandState {
      return { enabled: this.canExecute(commandId) };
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
        supportsUndoRedo: true,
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
