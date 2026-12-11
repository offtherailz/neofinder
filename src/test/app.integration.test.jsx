/**
 * Whole-app tests: mount <App/> with deterministic NEOCP and MPC data and
 * use it the way a person does (clicks, typing), checking what is on screen,
 * what is saved, and which requests reach the MPC.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import App from '../App';
import { makeFetch, neocpItem, existingUser, ephemCalls, requestedObjects, NIGHT, SITE } from './fixtures';

const saved = (key) => JSON.parse(localStorage.getItem(key));
const statusText = () => document.querySelector('.table-status')?.textContent ?? '';
const countChip = () => statusText().match(/(\d+)\s*\/\s*(\d+)/)?.slice(1).map(Number);
const button = (name) => screen.getByRole('button', { name });

// Six objects that each test a different filter rule.
const LIST = [
  neocpItem('SLOW1', { score: 100, v: 18 }),          // passes everything, slow
  neocpItem('FAST1', { score: 100, v: 19 }),          // passes, but too fast once the motion is known
  neocpItem('FAINT1', { score: 95, v: 21.5 }),        // too faint
  neocpItem('LOW1', { score: 60, v: 18 }),            // score too low
  neocpItem('BADB1', { score: 100, v: 18 }),          // note B (set below)
  neocpItem('NOEPH1', { score: 100, v: 19.5 }),       // the MPC returns no ephemeris for it
];
const MOTION = { SLOW1: 1, FAST1: 8, FAINT1: 2, LOW1: 2, BADB1: 2 };

let state;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NIGHT });
  state = { neocp: LIST.map((o) => ({ ...o })), motion: { ...MOTION } };
  vi.stubGlobal('fetch', vi.fn(makeFetch(state)));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function mount() {
  const utils = render(<App />);
  await waitFor(() => expect(countChip()).toBeDefined());
  return utils;
}

async function loadEphemerides() {
  fireEvent.click(button(/Carica effemeridi/));
  await waitFor(() => expect(statusText()).not.toMatch(/Caricamento/), { timeout: 15000 });
  // results reach the table in batches
  await act(async () => { await new Promise((r) => setTimeout(r, 2200)); });
}

describe('first visit and upgrades', () => {
  it('opens the setup wizard for a first-time visitor', async () => {
    render(<App />);
    expect(await screen.findByRole('dialog', { name: 'Configurazione guidata' })).toBeInTheDocument();
  });

  it('does not open the wizard for an existing user, and shows the news once after an upgrade', async () => {
    localStorage.setItem('savedPosition', JSON.stringify(SITE));
    await mount();
    expect(screen.queryByRole('dialog', { name: 'Configurazione guidata' })).toBeNull();
    expect(screen.getByRole('heading', { name: /Novità/ })).toBeInTheDocument();
  });
});

describe('filters', () => {
  const FILTER = { scoreMin: '90', vMax: '20', speedMax: '3', noteB: false };
  beforeEach(() => { state.neocp.find((o) => o.Temp_Desig === 'BADB1').Note = 'B'; });

  it('applies V, score and note filters even before the motion is known', async () => {
    existingUser({ filter: FILTER });
    await mount();
    // SLOW1, FAST1, NOEPH1 pass; FAINT1, LOW1, BADB1 do not
    expect(countChip()).toEqual([3, 6]);
  });

  it('after loading ephemerides only the speed limit removes more objects, and says how many', async () => {
    existingUser({ filter: FILTER });
    await mount();
    await loadEphemerides();
    expect(countChip()).toEqual([2, 6]); // FAST1 out
    expect(statusText()).toMatch(/1\s*escluso\s*per il moto/);
  });

  it('"Azzera" clears every filter', async () => {
    existingUser({ filter: FILTER });
    await mount();
    fireEvent.click(button(/^Filtri$/));
    fireEvent.click(button('Azzera'));
    expect(countChip()).toEqual([3, 6]); // asks first
    fireEvent.click(button('Sì'));
    await waitFor(() => expect(countChip()).toEqual([6, 6]));
    expect(saved('filter')).toEqual({});
  });
});

describe('ephemerides', () => {
  it('asks the MPC only for the filtered objects, once, and remembers them across reloads', async () => {
    existingUser({ filter: { scoreMin: '90', vMax: '20' } });
    const first = await mount();
    await loadEphemerides();
    expect(requestedObjects(state).sort()).toEqual(['BADB1', 'FAST1', 'NOEPH1', 'SLOW1']);

    // pressing again: everything is already known, including "no ephemeris" for NOEPH1
    const before = ephemCalls(state).length;
    fireEvent.click(button(/Carica effemeridi/));
    await act(async () => { await new Promise((r) => setTimeout(r, 500)); });
    expect(ephemCalls(state).length).toBe(before);

    // reload: restored from the browser, no request
    await act(async () => { await new Promise((r) => setTimeout(r, 1700)); }); // cache write
    first.unmount();
    await mount();
    await act(async () => { await new Promise((r) => setTimeout(r, 1200)); });
    expect(ephemCalls(state).length).toBe(before);
    const rows = [...document.querySelectorAll('.rdg-row')].map((r) => r.textContent);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.find((t) => t.includes('SLOW1'))).toMatch(/1\.00/); // average speed restored
  });

  it('asks again for an object the MPC has updated', async () => {
    existingUser({ filter: { scoreMin: '90', vMax: '20' } });
    const first = await mount();
    await loadEphemerides();
    await act(async () => { await new Promise((r) => setTimeout(r, 1700)); });
    first.unmount();
    state.neocp.find((o) => o.Temp_Desig === 'SLOW1').Updated = 'Updated Dec. 11.80 UT';
    const before = requestedObjects(state).length;
    await mount();
    await act(async () => { await new Promise((r) => setTimeout(r, 1200)); });
    fireEvent.click(button(/Carica effemeridi/));
    await waitFor(() => expect(requestedObjects(state).slice(before)).toEqual(['SLOW1']));
  });
});

describe('MPC parameters', () => {
  async function openSettings() {
    fireEvent.click(screen.getByTitle('Apri configurazioni posizione e camera'));
    return document.querySelector('.form-container');
  }

  it('saves the interval and the twilight choice', async () => {
    existingUser();
    await mount();
    const form = await openSettings();
    fireEvent.change(form.querySelector('select[name=int]'), { target: { name: 'int', value: '0' } });
    fireEvent.click(within(form).getByLabelText(/Crepuscolo astronomico/));
    await waitFor(() => expect(saved('ephemParams')).toMatchObject({ int: 0, sun: 'a' }));
  });

  it('custom coordinates typed in the settings become the position and survive a reload', async () => {
    existingUser();
    const first = await mount();
    const form = await openSettings();
    fireEvent.change(form.querySelector('select[name=Parallax]'), { target: { name: 'Parallax', value: '2' } });
    fireEvent.change(form.querySelector('input[name=lat]'), { target: { name: 'lat', value: '44.2' } });
    await waitFor(() => expect(saved('savedPosition').latitude).toBeCloseTo(44.2, 5));
    first.unmount();
    await mount();
    await waitFor(() => expect(saved('ephemParams')).toMatchObject({ Parallax: 2, lat: 44.2 }));
  });
});

describe('alerts', () => {
  const RULE = {
    id: 'r1', name: 'Bersagli', enabled: true, filter: { scoreMin: '90' }, lookaheadMin: 0,
    triggers: { newObject: true, entersFilter: true, comingSoon: true, removed: true },
    notify: { sound: false, system: false, phone: false },
  };

  it('announces a new object at night and counts it on the bell', async () => {
    existingUser({ alertRules: [RULE] });
    await mount();
    state.neocp.push(neocpItem('NEW1', { score: 99, v: 18.5 }));
    fireEvent.click(button(/Aggiorna asteroidi/));
    await waitFor(() => expect(document.querySelector('.bell-count')).toHaveTextContent('1'));
    expect(document.title).toBe('(1) Neo Finder');
  });

  it('deletes a rule with the bin button', async () => {
    existingUser({ alertRules: [RULE, { ...RULE, id: 'r2', name: 'Seconda' }] });
    await mount();
    fireEvent.click(screen.getByTitle(/^Avvisi/));
    fireEvent.click(await screen.findByRole('button', { name: /^Regole/ }));
    const card = screen.getByDisplayValue('Bersagli').closest('.alert-rule');
    fireEvent.click(within(card).getByTitle('Elimina regola'));
    fireEvent.click(within(card).getByRole('button', { name: 'Sì' }));
    await waitFor(() => expect(saved('alertRules').map((r) => r.id)).toEqual(['r2']));
    expect(screen.queryByDisplayValue('Bersagli')).toBeNull();
  });

  it('keeps a rule when the deletion is not confirmed', async () => {
    existingUser({ alertRules: [RULE] });
    await mount();
    fireEvent.click(screen.getByTitle(/^Avvisi/));
    fireEvent.click(await screen.findByRole('button', { name: /^Regole/ }));
    const card = screen.getByDisplayValue('Bersagli').closest('.alert-rule');
    fireEvent.click(within(card).getByTitle('Elimina regola'));
    fireEvent.click(within(card).getByRole('button', { name: 'No' }));
    expect(saved('alertRules').map((r) => r.id)).toEqual(['r1']);
    expect(window.confirm).not.toHaveBeenCalled();
  });

  it('drops the alerts of objects that left the NEOCP', async () => {
    existingUser({
      alertRules: [RULE],
      alertEvents: [{ id: 'e1', at: NIGHT.getTime() - 3600000, ruleId: 'r1', ruleName: 'Bersagli', desig: 'GONE1', kind: 'new' }],
    });
    await mount();
    await waitFor(() => expect(saved('alertEvents').some((e) => e.desig === 'GONE1' && e.kind !== 'removed')).toBe(false));
  });
});

describe('night plan', () => {
  it('plans the filtered objects with times and frames', async () => {
    existingUser({ filter: { scoreMin: '90', vMax: '20' } });
    await mount();
    fireEvent.click(button(/Piano/));
    const panel = await waitFor(() => document.querySelector('.plan-panel'));
    expect(within(panel).getByText(/Notte utile/)).toBeInTheDocument();
    expect(panel.querySelectorAll('.plan-blocks li').length).toBeGreaterThan(0);
  });
});
