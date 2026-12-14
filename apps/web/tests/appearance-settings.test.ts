import AppearancePage from '../src/routes/(app)/settings/appearance/+page.svelte';
import { getAccent, getThemePreference, setAccent, setTheme } from '$lib/stores/theme.svelte';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { expectNoViolations } from './a11y';

describe('appearance settings', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.dataset.theme = '';
    document.documentElement.dataset.accent = '';
    setTheme('dark');
    setAccent('indigo');
  });

  it('renders both choices as labelled radio groups', () => {
    render(AppearancePage);

    const groups = screen.getAllByRole('radiogroup');
    expect(groups).toHaveLength(2);
    expect(screen.getByRole('radiogroup', { name: 'Theme' })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Accent' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^Dark/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Indigo' })).toBeChecked();
  });

  it('moves the theme selection with the arrow keys and applies it', async () => {
    render(AppearancePage);
    const dark = screen.getByRole('radio', { name: /^Dark/ });
    dark.focus();

    await userEvent.keyboard('[ArrowRight]');

    expect(getThemePreference()).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(screen.getByRole('radio', { name: /^Light/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /^Light/ })).toHaveFocus();

    await userEvent.keyboard('[ArrowLeft]');
    expect(getThemePreference()).toBe('dark');
  });

  it('wraps from the first theme tile to the last with ArrowLeft', async () => {
    render(AppearancePage);
    screen.getByRole('radio', { name: /^Dark/ }).focus();

    await userEvent.keyboard('[ArrowLeft]');

    expect(getThemePreference()).toBe('system');
    expect(screen.getByRole('radio', { name: /^System/ })).toBeChecked();
  });

  it('selects and persists an accent preset, including by keyboard', async () => {
    render(AppearancePage);
    await userEvent.click(screen.getByRole('radio', { name: 'Teal' }));

    expect(getAccent()).toBe('teal');
    expect(document.documentElement.dataset.accent).toBe('teal');
    expect(localStorage.getItem('accent')).toBe('teal');
    expect(screen.getByRole('radio', { name: 'Teal' })).toBeChecked();

    screen.getByRole('radio', { name: 'Teal' }).focus();
    await userEvent.keyboard('[ArrowRight]');
    expect(getAccent()).toBe('green');
    expect(screen.getByRole('radio', { name: 'Green' })).toBeChecked();
  });

  it('says the choice is device-local and has no axe violations', async () => {
    render(AppearancePage);

    expect(screen.getByText('Saved on this device.')).toBeInTheDocument();
    await expectNoViolations(document.body);
  });
});
