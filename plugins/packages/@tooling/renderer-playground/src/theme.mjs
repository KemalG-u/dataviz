import { getThemeById } from '@grafana/data';

// Share the inspector's Grafana theme with the native controls and CodeMirror.
export function applyTheme(mode) {
  const base = getThemeById(`visual_refresh_${mode}`);
  const { background, text, border, action, primary, success, error } = base.colors;
  const tokens = {
    canvas: background.canvas,
    surface: background.primary,
    inset: background.secondary,
    text: text.primary,
    muted: text.secondary,
    divider: border.weak,
    outline: border.medium,
    hover: action.hover,
    accent: primary.main,
    'accent-hover': primary.mainEmphasis,
    'on-accent': primary.contrastText,
    success: success.text,
    error: error.text,
    'error-surface': error.subtleBackground,
  };
  const { style } = document.documentElement;
  style.colorScheme = mode;
  for (const [name, value] of Object.entries(tokens)) {
    style.setProperty(`--pg-${name}`, value);
  }
  return { ...base, flags: { ...base.flags, visualDesignRefresh: true } };
}
