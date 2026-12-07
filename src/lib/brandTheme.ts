export interface BrandThemeConfig {
  presetId: string;
  primaryColor: string;
  sidebarColor: string;
  surfaceColor: string;
  cardColor: string;
  accentColor: string;
  secondaryColor: string;
  inkColor: string;
  mutedColor: string;
}

export interface BrandThemePreset {
  id: string;
  nameAr: string;
  nameEn: string;
  theme: BrandThemeConfig;
}

export const DEFAULT_BRAND_THEME: BrandThemeConfig = {
  presetId: 'alkhwarizmi-heritage',
  primaryColor: '#572A35',
  sidebarColor: '#3E1C24',
  surfaceColor: '#F1E4D0',
  cardColor: '#FAF4EA',
  accentColor: '#B9674F',
  secondaryColor: '#A97C54',
  inkColor: '#302724',
  mutedColor: '#C6A39A',
};

export const DR_PHONE_BRAND_THEME: BrandThemeConfig = {
  presetId: 'drphone-cobalt',
  primaryColor: '#1D4ED8',
  sidebarColor: '#0B1220',
  surfaceColor: '#F1F5F9',
  cardColor: '#FFFFFF',
  accentColor: '#0284C7',
  secondaryColor: '#3B82F6',
  inkColor: '#0F172A',
  mutedColor: '#94A3B8',
};

export const MAS_BRAND_THEME: BrandThemeConfig = {
  presetId: 'mas-blue-red',
  primaryColor: '#1D4ED8',
  sidebarColor: '#0F2557',
  surfaceColor: '#EFF6FF',
  cardColor: '#FFFFFF',
  accentColor: '#DC2626',
  secondaryColor: '#B91C1C',
  inkColor: '#0F172A',
  mutedColor: '#93C5FD',
};

export const BRAND_THEME_PRESETS: BrandThemePreset[] = [
  {
    id: 'alkhwarizmi-heritage',
    nameAr: 'عنابي وكريمي (هوية الخوارزمي)',
    nameEn: 'Burgundy & Parchment (Al-Khwarizmi)',
    theme: DEFAULT_BRAND_THEME,
  },
  {
    id: 'mas-blue-red',
    nameAr: 'أزرق أساسي وأحمر (هوية مكتبة ماس)',
    nameEn: 'Blue Primary & Red (MAS Bookstore)',
    theme: MAS_BRAND_THEME,
  },
  {
    id: 'drphone-cobalt',
    nameAr: 'أزرق وأسود وأبيض (هوية دكتور فون)',
    nameEn: 'Cobalt Blue, Black & White (Dr. Phone)',
    theme: DR_PHONE_BRAND_THEME,
  },
  {
    id: 'emerald-ivory',
    nameAr: 'أخضر زمردي وعاجي (مؤسسي)',
    nameEn: 'Emerald & Ivory (Corporate)',
    theme: {
      presetId: 'emerald-ivory',
      primaryColor: '#0F5132',
      sidebarColor: '#082F1E',
      surfaceColor: '#F2F6F3',
      cardColor: '#FFFFFF',
      accentColor: '#198754',
      secondaryColor: '#6C9A82',
      inkColor: '#14241C',
      mutedColor: '#A3BFB1',
    },
  },
  {
    id: 'obsidian-gold',
    nameAr: 'أسود ملكي وذهبي (فاخر)',
    nameEn: 'Obsidian & Gold (Luxury)',
    theme: {
      presetId: 'obsidian-gold',
      primaryColor: '#1F2937',
      sidebarColor: '#090D16',
      surfaceColor: '#F5F4F0',
      cardColor: '#FFFFFF',
      accentColor: '#B45309',
      secondaryColor: '#D97706',
      inkColor: '#111827',
      mutedColor: '#9CA3AF',
    },
  },
];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function normalizeHexColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (HEX_COLOR_RE.test(trimmed)) return trimmed.toUpperCase();
  return fallback;
}

export function sanitizeBrandTheme(input: Partial<BrandThemeConfig> | null | undefined): BrandThemeConfig {
  const src = input || {};
  return {
    presetId: typeof src.presetId === 'string' && src.presetId.trim() ? src.presetId.trim() : 'custom',
    primaryColor: normalizeHexColor(src.primaryColor, DEFAULT_BRAND_THEME.primaryColor),
    sidebarColor: normalizeHexColor(src.sidebarColor, DEFAULT_BRAND_THEME.sidebarColor),
    surfaceColor: normalizeHexColor(src.surfaceColor, DEFAULT_BRAND_THEME.surfaceColor),
    cardColor: normalizeHexColor(src.cardColor, DEFAULT_BRAND_THEME.cardColor),
    accentColor: normalizeHexColor(src.accentColor, DEFAULT_BRAND_THEME.accentColor),
    secondaryColor: normalizeHexColor(src.secondaryColor, DEFAULT_BRAND_THEME.secondaryColor),
    inkColor: normalizeHexColor(src.inkColor, DEFAULT_BRAND_THEME.inkColor),
    mutedColor: normalizeHexColor(src.mutedColor, DEFAULT_BRAND_THEME.mutedColor),
  };
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = normalizeHexColor(hex, '#000000').slice(1);
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

export function getRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const channels = [r, g, b].map((v) => {
    const srgb = v / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

/**
 * Picks crisp readable foreground text color for any user-selected brand background.
 */
export function getContrastTextColor(bgHex: string, lightPreferred = '#FFFFFF', darkPreferred = '#0F172A'): string {
  const lum = getRelativeLuminance(bgHex);
  return lum > 0.42 ? darkPreferred : lightPreferred;
}

export function computeBrandCssVars(themeInput: Partial<BrandThemeConfig> | null | undefined): Record<string, string> {
  const theme = sanitizeBrandTheme(themeInput);
  const onPrimary = getContrastTextColor(
    theme.primaryColor,
    theme.presetId === 'alkhwarizmi-heritage' ? '#F1E4D0' : '#FFFFFF',
    theme.inkColor,
  );
  const onSidebar = getContrastTextColor(
    theme.sidebarColor,
    theme.presetId === 'alkhwarizmi-heritage' ? '#F1E4D0' : '#FFFFFF',
    theme.inkColor,
  );
  const onAccent = getContrastTextColor(theme.accentColor, '#FFFFFF', theme.inkColor);
  const primaryRgb = hexToRgb(theme.primaryColor);
  const accentRgb = hexToRgb(theme.accentColor);
  const surfaceRgb = hexToRgb(theme.surfaceColor);
  const cardRgb = hexToRgb(theme.cardColor);
  const sidebarRgb = hexToRgb(theme.sidebarColor);
  const inkRgb = hexToRgb(theme.inkColor);

  return {
    '--ak-burgundy': theme.primaryColor,
    '--ak-burgundy-deep': theme.sidebarColor,
    '--ak-parchment': theme.surfaceColor,
    '--ak-parchment-light': theme.cardColor,
    '--ak-terracotta': theme.accentColor,
    '--ak-copper': theme.secondaryColor,
    '--ak-ink': theme.inkColor,
    '--ak-rose': theme.mutedColor,
    '--brand-primary': theme.primaryColor,
    '--brand-primary-deep': theme.sidebarColor,
    '--brand-surface': theme.surfaceColor,
    '--brand-surface-light': theme.cardColor,
    '--brand-accent': theme.accentColor,
    '--brand-secondary': theme.secondaryColor,
    '--brand-ink': theme.inkColor,
    '--brand-muted': theme.mutedColor,
    '--brand-on-primary': onPrimary,
    '--brand-on-sidebar': onSidebar,
    '--brand-on-accent': onAccent,
    '--brand-primary-rgb': `${primaryRgb.r}, ${primaryRgb.g}, ${primaryRgb.b}`,
    '--brand-accent-rgb': `${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}`,
    '--brand-surface-rgb': `${surfaceRgb.r}, ${surfaceRgb.g}, ${surfaceRgb.b}`,
    '--brand-card-rgb': `${cardRgb.r}, ${cardRgb.g}, ${cardRgb.b}`,
    '--brand-sidebar-rgb': `${sidebarRgb.r}, ${sidebarRgb.g}, ${sidebarRgb.b}`,
    '--brand-ink-rgb': `${inkRgb.r}, ${inkRgb.g}, ${inkRgb.b}`,
  };
}
