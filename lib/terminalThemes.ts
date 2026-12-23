export const TERMINAL_THEMES = [
  { id: 'deep-sea-green', name: 'Deep Sea Green', primary: '#075056', secondary: '#E4EEF0', ink: '#16232A', highlight: '#FF5804', badgeText: '#FFFFFF' },
  { id: 'blaze-orange', name: 'Blaze Orange', primary: '#FF5804', secondary: '#E4EEF0', ink: '#16232A', highlight: '#075056', badgeText: '#FFFFFF' },
  { id: 'cordillera-plum', name: 'Cordillera Plum', primary: '#5A2D58', secondary: '#E4EEF0', ink: '#16232A', highlight: '#FF5804', badgeText: '#FFFFFF' },
  { id: 'mirage-studio', name: 'Mirage Studio', primary: '#16232A', secondary: '#E4EEF0', ink: '#16232A', highlight: '#FF5804', badgeText: '#FFFFFF' },
] as const;

export type TerminalThemeId = typeof TERMINAL_THEMES[number]['id'];
export const DEFAULT_TERMINAL_THEME: TerminalThemeId = 'deep-sea-green';
export const TERMINAL_THEME_STORAGE_KEY = 'csda_terminal_theme_v1';

export function getTerminalTheme(themeId: string) {
  return TERMINAL_THEMES.find(theme => theme.id === themeId) || TERMINAL_THEMES[0];
}

export function terminalThemeCssVariables(themeId: string): Record<string, string> {
  const theme = getTerminalTheme(themeId);
  return {
    '--terminal-primary': theme.primary,
    '--terminal-secondary': theme.secondary,
    '--terminal-ink': theme.ink,
    '--terminal-highlight': theme.highlight,
    '--terminal-badge-text': theme.badgeText,
    '--terminal-action-text': theme.primary === '#FF5804' ? theme.ink : theme.badgeText,
    '--terminal-highlight-text': theme.highlight === '#FF5804' ? theme.ink : theme.badgeText,
    '--brand-primary': theme.primary,
    '--brand-secondary': theme.ink,
    '--brand-tint': theme.secondary,
    '--brand-contrast-text': theme.primary === '#FF5804' ? theme.ink : theme.badgeText,
    '--brand-badge-text': theme.primary === '#FF5804' ? theme.ink : theme.primary,
  };
}
