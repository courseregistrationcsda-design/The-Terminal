export type AppBrandTheme = {
  primary: string;
  secondary: string;
  tint: string;
  badgeText: string;
  contrastText: string;
};

const PALETTES = {
  terminal: { primary: '#2563EB', secondary: '#18181B', tint: '#EFF6FF', badgeText: '#1D4ED8' },
  homeschool: { primary: '#036647', secondary: '#8F0B3A', tint: '#ECFDF5', badgeText: '#036647' },
  saturday: { primary: '#8F0B3A', secondary: '#0B684E', tint: '#FDF2F6', badgeText: '#8F0B3A' },
  csda: { primary: '#E11D5A', secondary: '#18181B', tint: '#FFF1F5', badgeText: '#BE123C' },
} as const;

const FUTURE_COLORS = ['#0F766E', '#4338CA', '#B45309', '#6D28D9'] as const;

function relativeLuminance(hex: string) {
  const channels = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const linear = channels.map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

function contrastText(primary: string) {
  const luminance = relativeLuminance(primary);
  const whiteContrast = 1.05 / (luminance + 0.05);
  const darkContrast = (luminance + 0.05) / 0.05;
  return whiteContrast >= darkContrast ? '#FFFFFF' : '#000000';
}

function isHexColor(color?: string | null): color is string {
  return Boolean(color && /^#[\da-f]{6}$/i.test(color));
}

function customBadgeText(primary: string) {
  const tint = `#${[1, 3, 5].map((offset) => {
    const channel = Math.round(parseInt(primary.slice(offset, offset + 2), 16) * 0.1 + 255 * 0.9);
    return channel.toString(16).padStart(2, '0');
  }).join('')}`;
  const foreground = relativeLuminance(primary);
  const background = relativeLuminance(tint);
  const contrast = (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
  return contrast >= 4.5 ? primary : '#18181B';
}

export function resolveAppTheme(appId?: string | null, appName?: string | null, accentColor?: string | null): AppBrandTheme {
  const identity = `${appId ?? ''} ${appName ?? ''}`.toLowerCase();
  let palette: Omit<AppBrandTheme, 'contrastText'> | null = null;

  if (identity.includes('homeschool')) palette = PALETTES.homeschool;
  else if (identity.includes('saturday') || identity.includes('bookreative')) palette = PALETTES.saturday;
  else if (identity.includes('term') || identity.includes('2027') || identity.includes('csda')) palette = PALETTES.csda;

  if (palette) return { ...palette, contrastText: contrastText(palette.primary) };
  if (!appId && !appName) return { ...PALETTES.terminal, contrastText: contrastText(PALETTES.terminal.primary) };
  if (['all', 'settings', 'banners'].includes((appId ?? '').toLowerCase())) {
    return { ...PALETTES.terminal, contrastText: contrastText(PALETTES.terminal.primary) };
  }

  let primary: string;
  if (isHexColor(accentColor)) {
    primary = accentColor.toUpperCase();
  } else {
    const key = identity || 'future-app';
    const hash = Array.from(key).reduce((value, character) => (value * 31 + character.charCodeAt(0)) >>> 0, 7);
    primary = FUTURE_COLORS[hash % FUTURE_COLORS.length];
  }

  return {
    primary,
    secondary: '#18181B',
    tint: `color-mix(in srgb, ${primary} 10%, #FFFFFF)`,
    badgeText: customBadgeText(primary),
    contrastText: contrastText(primary),
  };
}
