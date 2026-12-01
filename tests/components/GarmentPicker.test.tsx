// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import type { Mask } from '@/lib/image/garmentMask';
import type { Point } from '@/lib/image/samModel';

const cut = vi.hoisted(() => vi.fn(async () => ({
  cutout: new Blob([new Uint8Array([1])], { type: 'image/png' }),
  garmentJpeg: new Blob([new Uint8Array([2])], { type: 'image/jpeg' }),
  hash: 'h-garment',
})));
vi.mock('@/lib/image/garmentMask', async (orig) => ({
  ...(await orig<typeof import('@/lib/image/garmentMask')>()),
  cutGarment: cut,
}));

import { GarmentPicker, type PickerSession } from '@/components/GarmentPicker';

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const SIZE = { width: 200, height: 100 };
/** A mask of the photo with the given share selected. */
const maskOf = (share: number): Mask => {
  const alpha = new Uint8ClampedArray(SIZE.width * SIZE.height);
  alpha.fill(255, 0, Math.round(alpha.length * share));
  return { alpha, ...SIZE };
};
function session(over: Partial<PickerSession> = {}): PickerSession {
  return {
    open: vi.fn(async () => 'ready' as const),
    select: vi.fn(async () => [maskOf(0.1), maskOf(0.3), maskOf(0.8)]),
    close: vi.fn(),
    ...over,
  };
}
const jpeg = new Blob([new Uint8Array([9])], { type: 'image/jpeg' });
const photo = () => screen.getByRole('button', { name: 'Your photo. Tap the garment to select it.' });
/** Tap the displayed photo (shown at 100×50, i.e. half size) at a display position. */
function tap(x: number, y: number) {
  const el = photo();
  el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 50, right: 100, bottom: 50, x: 0, y: 0, toJSON: () => ({}) });
  fireEvent.click(el, { clientX: x, clientY: y, detail: 1 });
}
const keep = () => screen.getByRole('button', { name: 'Keep this' }) as HTMLButtonElement;

function show(s: PickerSession = session()) {
  const onDone = vi.fn();
  render(<GarmentPicker jpeg={jpeg} previewUrl="blob:p" size={SIZE} session={s} onDone={onDone} />);
  return { onDone, s };
}

describe('GarmentPicker', () => {
  it('shows the title, help and buttons; Keep this starts disabled', async () => {
    show();
    expect(screen.getByRole('heading', { name: 'Keep just the garment?' })).toBeTruthy();
    expect(screen.getByText('Wearing it in the photo? Tap the piece you want to keep.')).toBeTruthy();
    for (const name of ['Use the whole photo', 'Choose another photo', 'Undo']) expect(screen.getByRole('button', { name })).toBeTruthy();
    await waitFor(() => expect(photo()).toBeTruthy());
    expect(keep().disabled).toBe(true);
  });

  it('a tap is sent in photo pixels and enables Keep this', async () => {
    const { s } = show();
    await waitFor(() => photo());
    tap(50, 25);
    await waitFor(() => expect(keep().disabled).toBe(false));
    expect(s.select).toHaveBeenCalledWith([{ x: 100, y: 50 }]);
  });

  it('Undo removes the last tap', async () => {
    const { s } = show();
    await waitFor(() => photo());
    tap(10, 10);
    await waitFor(() => expect(s.select).toHaveBeenCalledTimes(1));
    tap(20, 20);
    await waitFor(() => expect(s.select).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(s.select).toHaveBeenCalledTimes(3));
    expect((s.select as ReturnType<typeof vi.fn>).mock.calls[2][0] as Point[]).toEqual([{ x: 20, y: 20 }]);
  });

  it('Smaller and Bigger step through the three candidates; the ends disable', async () => {
    show();
    await waitFor(() => photo());
    tap(50, 25);
    const smaller = () => screen.getByRole('button', { name: 'Smaller' }) as HTMLButtonElement;
    const bigger = () => screen.getByRole('button', { name: 'Bigger' }) as HTMLButtonElement;
    await waitFor(() => expect(smaller().disabled).toBe(false));
    expect(bigger().disabled).toBe(false);
    fireEvent.click(bigger());
    expect(bigger().disabled).toBe(true);
    fireEvent.click(smaller());
    fireEvent.click(smaller());
    expect(smaller().disabled).toBe(true);
  });

  it('Smaller and Bigger are disabled before a tap', async () => {
    show();
    await waitFor(() => photo());
    expect((screen.getByRole('button', { name: 'Smaller' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Bigger' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('a tiny selection is refused', async () => {
    show(session({ select: vi.fn(async () => [maskOf(0.002), maskOf(0.005), maskOf(0.008)]) }));
    await waitFor(() => photo());
    tap(50, 25);
    await waitFor(() => expect(screen.getByText('Tap closer to the middle of the garment.')).toBeTruthy());
    expect(keep().disabled).toBe(true);
  });

  it('Keep this cuts the garment and returns it', async () => {
    const { onDone } = show();
    await waitFor(() => photo());
    tap(50, 25);
    await waitFor(() => expect(keep().disabled).toBe(false));
    fireEvent.click(keep());
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ kind: 'garment', hash: 'h-garment' })));
    expect(cut).toHaveBeenCalledWith(jpeg, expect.objectContaining({ width: 200, height: 100 }));
    // The middle candidate (30% of the photo) was cut, not the whole figure.
    const cutMask = (cut.mock.calls[0] as unknown as [Blob, Mask])[1];
    expect(cutMask.alpha.filter((v) => v >= 128).length / cutMask.alpha.length).toBeCloseTo(0.3, 1);
  });

  it('Use the whole photo after taps returns whole; Choose another photo returns cancel', async () => {
    const { onDone } = show();
    await waitFor(() => photo());
    tap(50, 25);
    fireEvent.click(screen.getByRole('button', { name: 'Use the whole photo' }));
    expect(onDone).toHaveBeenLastCalledWith({ kind: 'whole' });
    expect(cut).not.toHaveBeenCalled();
    cleanup();
    const other = show();
    await waitFor(() => photo());
    fireEvent.click(screen.getByRole('button', { name: 'Choose another photo' }));
    expect(other.onDone).toHaveBeenLastCalledWith({ kind: 'cancel' });
  });

  it('while Keep this is cutting, the other choices do nothing: exactly one result', async () => {
    let finish!: (v: unknown) => void;
    cut.mockImplementationOnce(() => new Promise((r) => { finish = r; }) as never);
    const { onDone } = show();
    await waitFor(() => photo());
    tap(50, 25);
    await waitFor(() => expect(keep().disabled).toBe(false));
    fireEvent.click(keep());
    fireEvent.click(screen.getByRole('button', { name: 'Use the whole photo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Choose another photo' }));
    fireEvent.click(keep());
    finish({ cutout: new Blob([]), garmentJpeg: new Blob([]), hash: 'h-late' });
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ kind: 'garment', hash: 'h-late' }));
  });

  it('after a choice, no further choice is reported', async () => {
    const { onDone } = show();
    await waitFor(() => photo());
    fireEvent.click(screen.getByRole('button', { name: 'Use the whole photo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Choose another photo' }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('a model that fails shows the failure line with only the two ways out', async () => {
    show(session({ open: vi.fn(async () => 'failed' as const) }));
    await waitFor(() => expect(screen.getByText("We can't cut out a garment on this phone right now.")).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Keep this' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Your photo. Tap the garment to select it.' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Use the whole photo' })).toBeTruthy();
  });

  it('a tap that fails mid-way shows the failure line', async () => {
    show(session({ select: vi.fn(async () => null) }));
    await waitFor(() => photo());
    tap(50, 25);
    await waitFor(() => expect(screen.getByText("We can't cut out a garment on this phone right now.")).toBeTruthy());
  });

  it('while reading the photo it says it can take up to a minute, and the whole photo stays available', async () => {
    show(session({ open: vi.fn(() => new Promise<'ready'>(() => {})) }));
    await waitFor(() => expect(screen.getByText('Reading your photo – this can take up to a minute on a phone.')).toBeTruthy());
    expect((screen.getByRole('button', { name: 'Use the whole photo' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('shows "Getting ready…" while the model downloads', async () => {
    let finish!: (v: 'ready') => void;
    const open = vi.fn((_j: Blob, onWaiting?: () => void) => { onWaiting?.(); return new Promise<'ready'>((r) => { finish = r; }); });
    show(session({ open: open as PickerSession['open'] }));
    await waitFor(() => expect(screen.getByText('Getting ready…')).toBeTruthy());
    finish('ready');
    await waitFor(() => expect(screen.queryByText('Getting ready…')).toBeNull());
  });
});
