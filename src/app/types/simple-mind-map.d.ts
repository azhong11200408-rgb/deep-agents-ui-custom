declare module "simple-mind-map" {
  export interface SimpleMindMapOptions {
    el: HTMLElement;
    data: unknown;
    layout?: string;
    readonly?: boolean;
    fit?: boolean;
    fitPadding?: number;
    theme?: string;
    themeConfig?: Record<string, unknown>;
    textAutoWrapWidth?: number;
    mousewheelAction?: string;
    openPerformance?: boolean;
    errorHandler?: (code: string, error: unknown) => void;
  }

  export default class MindMap {
    constructor(options: SimpleMindMapOptions);
    static usePlugin(plugin: unknown): typeof MindMap;
    static extendNodeDataNoStylePropList(properties: string[]): void;
    on(event: string, listener: (...args: unknown[]) => void): void;
    off(event: string, listener: (...args: unknown[]) => void): void;
    updateData(data: unknown): void;
    setThemeConfig(config: Record<string, unknown>): void;
    resize(): void;
    destroy(): void;
    export(type: string, isDownload?: boolean, name?: string): Promise<unknown>;
    view: {
      fit(): void;
      narrow(): void;
      enlarge(): void;
    };
  }
}

declare module "simple-mind-map/src/plugins/Export.js" {
  const ExportPlugin: unknown;
  export default ExportPlugin;
}
