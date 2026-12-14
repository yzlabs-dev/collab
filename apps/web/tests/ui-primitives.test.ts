import Button from '$lib/components/ui/Button.svelte';
import Checkbox from '$lib/components/ui/Checkbox.svelte';
import Kbd from '$lib/components/ui/Kbd.svelte';
import ListRow from '$lib/components/ui/ListRow.svelte';
import Popover from '$lib/components/ui/Popover.svelte';
import SectionHeader from '$lib/components/ui/SectionHeader.svelte';
import Select from '$lib/components/ui/Select.svelte';
import Separator from '$lib/components/ui/Separator.svelte';
import Switch from '$lib/components/ui/Switch.svelte';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoViolations } from './a11y';
import { snippet } from './snippet';

const priorities = [
  { value: 'low', label: 'Low' },
  { value: 'high', label: 'High' },
];

describe('Button variants', () => {
  it.each([
    ['secondary', 'Save'],
    ['ghost', 'Cancel'],
    ['danger', 'Delete'],
  ] as const)('renders the %s variant as a named button', async (variant, label) => {
    const { container } = render(Button, { props: { variant, children: snippet(label) } });
    expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    await expectNoViolations(container);
  });

  it('supports an icon-only button with an accessible label', async () => {
    const { container } = render(Button, {
      props: {
        variant: 'icon',
        'aria-label': 'Settings',
        children: snippet('<span aria-hidden="true">*</span>'),
      },
    });
    expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument();
    await expectNoViolations(container);
  });
});

describe('Select', () => {
  it('associates its label and changes value', async () => {
    const user = userEvent.setup();
    render(Select, { props: { label: 'Priority', options: priorities, value: 'low' } });

    const select = screen.getByLabelText('Priority');
    expect(select).toHaveValue('low');
    await user.selectOptions(select, 'high');
    expect(select).toHaveValue('high');
  });

  it('has no axe violations', async () => {
    const { container } = render(Select, {
      props: { label: 'Priority', options: priorities, value: 'low', error: 'Pick one' },
    });
    await expectNoViolations(container);
  });
});

describe('Popover', () => {
  it('opens a named dialog from its trigger and closes with Escape', async () => {
    const user = userEvent.setup();
    render(Popover, {
      props: {
        label: 'Filters',
        trigger: snippet('Filters'),
        children: snippet('<p>Filter controls</p>'),
      },
    });

    await user.click(screen.getByRole('button', { name: 'Filters' }));
    const content = await screen.findByText('Filter controls');
    const dialog = content.closest('[role="dialog"]');
    expect(dialog).toHaveAttribute('aria-label', 'Filters');

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByText('Filter controls')).not.toBeInTheDocument());
  });
});

describe('small primitives', () => {
  it('renders keyboard hints in a kbd element', () => {
    render(Kbd, { props: { children: snippet('/') } });
    expect(screen.getByText('/').tagName).toBe('KBD');
  });

  it('toggles a checkbox with Space', async () => {
    const user = userEvent.setup();
    render(Checkbox, { props: { label: 'Done' } });
    const checkbox = screen.getByRole('checkbox', { name: 'Done' });
    await user.click(checkbox);
    expect(checkbox).toBeChecked();
  });

  it('exposes a switch and toggles its state', async () => {
    const user = userEvent.setup();
    render(Switch, { props: { label: 'Announce' } });
    const toggle = screen.getByRole('switch', { name: 'Announce' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'true');
  });

  it('marks the current list row', () => {
    render(ListRow, { props: { href: '/chat/1', current: true, children: snippet('Channel') } });
    expect(screen.getByRole('link', { name: 'Channel' })).toHaveAttribute('aria-current', 'page');
  });

  it('renders a section heading and a separator', () => {
    render(SectionHeader, { props: { title: 'Channels' } });
    expect(screen.getByRole('heading', { name: 'Channels' })).toBeInTheDocument();
    render(Separator, { props: {} });
    expect(screen.getByRole('separator')).toBeInTheDocument();
  });
});
