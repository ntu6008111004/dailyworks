import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CustomSelect } from '../../src/components/CustomSelect';
import { StatusSelect } from '../../src/components/StatusSelect';

afterEach(cleanup);

const PEOPLE = Array.from({ length: 12 }, (_, index) => ({ value: `u${index}`, label: `พนักงาน ${index}` }));

const Harness = ({ options, initial, onChange = () => {}, ...props }) => {
  const [value, setValue] = useState(initial);
  return <CustomSelect ariaLabel="พนักงาน" options={options} value={value} onChange={(next) => { setValue(next); onChange(next); }} {...props} />;
};

const trigger = () => screen.getByRole('button', { name: /^พนักงาน:/ });
const optionLabels = () => screen.getAllByRole('option').map((option) => option.textContent);

describe('CustomSelect', () => {
  it('shows the picked label, opens on press and reports the choice', () => {
    const onChange = vi.fn();
    render(<Harness options={['ก', 'ข', 'ค']} initial="ก" onChange={onChange} />);
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(trigger());
    expect(screen.getByRole('option', { name: 'ก' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('option', { name: 'ค' }));
    expect(onChange).toHaveBeenCalledWith('ค');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(trigger().textContent).toBe('ค');
  });

  it('is usable from the keyboard alone', () => {
    const onChange = vi.fn();
    render(<Harness options={['ก', 'ข', 'ค']} initial="ก" onChange={onChange} />);
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
    const menu = screen.getByRole('listbox').parentElement;
    fireEvent.keyDown(menu, { key: 'ArrowUp' }); // wraps from the first to the last
    fireEvent.keyDown(menu, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('ค');
  });

  it('Escape closes only the list, not the popup around it', () => {
    const onEscape = vi.fn();
    render(<div onKeyDown={(event) => { if (event.key === 'Escape') onEscape(); }}><Harness options={['ก', 'ข']} initial="ก" /></div>);
    fireEvent.click(trigger());
    fireEvent.keyDown(screen.getByRole('listbox').parentElement, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onEscape).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger());
  });

  it('gives a long list a search box by itself and says when nothing matches', () => {
    render(<Harness options={PEOPLE} initial="u0" />);
    fireEvent.click(trigger());
    const search = screen.getByRole('textbox', { name: 'ค้นหาในรายการ' });
    fireEvent.change(search, { target: { value: ' 11 ' } });
    expect(optionLabels()).toEqual(['พนักงาน 11']);
    fireEvent.change(search, { target: { value: 'ไม่มีจริง' } });
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText('ไม่พบรายการที่ค้นหา')).toBeTruthy();
  });

  it('stays open when the phone keyboard resizes the screen', () => {
    render(<Harness options={PEOPLE} initial="u0" />);
    fireEvent.click(trigger());
    fireEvent(window, new Event('resize'));
    expect(screen.getByRole('listbox')).toBeTruthy();
  });

  it('closes on a press outside and never opens while disabled', () => {
    const { rerender } = render(<CustomSelect ariaLabel="พนักงาน" options={['ก']} value="ก" onChange={() => {}} />);
    fireEvent.click(trigger());
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('listbox')).toBeNull();
    rerender(<CustomSelect ariaLabel="พนักงาน" options={['ก']} value="ก" onChange={() => {}} disabled />);
    fireEvent.click(trigger());
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

describe('StatusSelect', () => {
  it('changes the status without triggering the card or row it sits in', () => {
    const onChange = vi.fn();
    const onCardClick = vi.fn();
    render(<div onClick={onCardClick}><StatusSelect status="กำลังทำ" statuses={['กำลังทำ', 'รอตรวจ']} onChange={onChange} /></div>);
    fireEvent.click(screen.getByRole('button', { name: /สถานะ: กำลังทำ/ }));
    fireEvent.click(screen.getByRole('option', { name: 'รอตรวจ' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('รอตรวจ');
    expect(onCardClick).not.toHaveBeenCalled();
  });

  it('does not save again when the same status is picked, and is plain text when read-only', () => {
    const onChange = vi.fn();
    const { rerender } = render(<StatusSelect status="กำลังทำ" statuses={['กำลังทำ', 'รอตรวจ']} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button'));
    fireEvent.click(screen.getByRole('option', { name: 'กำลังทำ' }));
    expect(onChange).not.toHaveBeenCalled();
    rerender(<StatusSelect status="กำลังทำ" statuses={[]} onChange={onChange} readOnly />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('กำลังทำ')).toBeTruthy();
  });
});
