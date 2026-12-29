declare const SCHEMA: typeof import('./schema.ts').root;
declare const CONTROL_ICONS: Record<string, string>;

declare module '@grafana/viz-renderer/icons.json' {
  const icons: Record<string, string>;
  export default icons;
}
declare const LOCAL: boolean;
