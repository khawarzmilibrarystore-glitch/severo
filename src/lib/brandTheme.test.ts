import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BRAND_THEME_PRESETS,
  computeBrandCssVars,
  DEFAULT_BRAND_THEME,
  DR_PHONE_BRAND_THEME,
  getContrastTextColor,
  MAS_BRAND_THEME,
  normalizeHexColor,
  sanitizeBrandTheme,
} from './brandTheme';

test('normalizeHexColor validates 6-digit hex codes and falls back safely', () => {
  assert.equal(normalizeHexColor('#1d4ed8', '#000000'), '#1D4ED8');
  assert.equal(normalizeHexColor('javascript:alert(1)', '#572A35'), '#572A35');
  assert.equal(normalizeHexColor('#xyz', '#572A35'), '#572A35');
});

test('sanitizeBrandTheme merges partial input with safe defaults', () => {
  const sanitized = sanitizeBrandTheme({ primaryColor: '#1D4ED8', sidebarColor: '#0B1220' });
  assert.equal(sanitized.primaryColor, '#1D4ED8');
  assert.equal(sanitized.sidebarColor, '#0B1220');
  assert.equal(sanitized.surfaceColor, DEFAULT_BRAND_THEME.surfaceColor);
});

test('getContrastTextColor returns light text for dark colors and dark text for light colors', () => {
  assert.equal(getContrastTextColor('#0B1220'), '#FFFFFF');
  assert.equal(getContrastTextColor('#1D4ED8'), '#FFFFFF');
  assert.equal(getContrastTextColor('#FFFFFF'), '#0F172A');
  assert.equal(getContrastTextColor('#F1E4D0'), '#0F172A');
});

test('computeBrandCssVars produces Dr. Phone blue/black/white CSS variables', () => {
  const vars = computeBrandCssVars(DR_PHONE_BRAND_THEME);
  assert.equal(vars['--brand-primary'], '#1D4ED8');
  assert.equal(vars['--brand-primary-deep'], '#0B1220');
  assert.equal(vars['--brand-surface-light'], '#FFFFFF');
  assert.equal(vars['--brand-on-primary'], '#FFFFFF');
  assert.equal(vars['--brand-on-sidebar'], '#FFFFFF');
  assert.ok(BRAND_THEME_PRESETS.length >= 4);
});

test('computeBrandCssVars produces MAS Bookstore blue primary and red accent CSS variables', () => {
  const vars = computeBrandCssVars(MAS_BRAND_THEME);
  assert.equal(vars['--brand-primary'], '#1D4ED8');
  assert.equal(vars['--brand-primary-deep'], '#0F2557');
  assert.equal(vars['--brand-accent'], '#DC2626');
  assert.equal(vars['--brand-secondary'], '#B91C1C');
  assert.equal(vars['--brand-on-primary'], '#FFFFFF');
  assert.equal(vars['--brand-on-sidebar'], '#FFFFFF');
  assert.equal(vars['--brand-on-accent'], '#FFFFFF');
  assert.ok(BRAND_THEME_PRESETS.some((p) => p.id === 'mas-blue-red'));
});
