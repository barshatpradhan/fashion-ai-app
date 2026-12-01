// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

const prepared = { jpeg: new Blob([new Uint8Array([1])], { type: 'image/jpeg' }), width: 10, height: 10, hash: 'h' };
vi.mock('@/lib/image/prepare', async (orig) => ({
  ...(await orig<typeof import('@/lib/image/prepare')>()),
  prepareImage: vi.fn(async () => prepared),
}));
vi.mock('@/lib/image/samModel', () => ({ preloadSam: vi.fn(async () => {}), GarmentSession: class {} }));
const garment = { kind: 'garment', cutout: new Blob([new Uint8Array([2])]), garmentJpeg: new Blob([new Uint8Array([3])]), hash: 'g' };
vi.mock('@/components/GarmentPicker', () => ({
  GarmentPicker: ({ onDone }: { onDone: (r: unknown) => void }) => (
    <div>
      <p>Picker open</p>
      <button type="button" onClick={() => onDone(garment)}>Keep this</button>
      <button type="button" onClick={() => onDone({ kind: 'whole' })}>Use the whole photo</button>
      <button type="button" onClick={() => onDone({ kind: 'cancel' })}>Choose another photo</button>
    </div>
  ),
}));

const device = vi.hoisted(() => ({ canRun: true }));
vi.mock('@/lib/image/deviceSupport', () => ({ canRunImageModels: () => device.canRun }));

import { PhotoField } from '@/components/PhotoField';
import { preloadSam } from '@/lib/image/samModel';

afterEach(() => { cleanup(); vi.clearAllMocks(); device.canRun = true; });

function show() {
  const onChange = vi.fn();
  const onPending = vi.fn();
  render(<PhotoField id="photo" label="Photo" onChange={onChange} onPending={onPending} onError={vi.fn()} />);
  const input = screen.getByLabelText('Photo') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File([new Uint8Array([1])], 'me.jpg', { type: 'image/jpeg' })] } });
  return { onChange, onPending, input };
}

describe('PhotoField', () => {
  it('starts the model download when shown', () => {
    render(<PhotoField id="photo" label="Photo" onChange={vi.fn()} onPending={vi.fn()} onError={vi.fn()} />);
    expect(preloadSam).toHaveBeenCalled();
  });

  it('picking a file opens the picker and reports pending until a choice is made', async () => {
    const { onPending, onChange } = show();
    await waitFor(() => expect(screen.getByText('Picker open')).toBeTruthy());
    expect(onPending).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Keep this' }));
    expect(onChange).toHaveBeenLastCalledWith({ prepared, pick: garment });
    expect(onPending).toHaveBeenLastCalledWith(false);
    expect(screen.queryByText('Picker open')).toBeNull();
    expect(screen.getByText('Garment kept')).toBeTruthy();
  });

  it('the whole photo is a choice too', async () => {
    const { onChange } = show();
    await waitFor(() => screen.getByText('Picker open'));
    fireEvent.click(screen.getByRole('button', { name: 'Use the whole photo' }));
    expect(onChange).toHaveBeenLastCalledWith({ prepared, pick: { kind: 'whole' } });
    expect(screen.getByText('Whole photo')).toBeTruthy();
  });

  it('choosing another photo clears the field and keeps nothing', async () => {
    const { onChange, onPending, input } = show();
    await waitFor(() => screen.getByText('Picker open'));
    fireEvent.click(screen.getByRole('button', { name: 'Choose another photo' }));
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(onPending).toHaveBeenLastCalledWith(false);
    expect(input.value).toBe('');
  });

  // iPhone cannot hold the picker's model (Safari killed the tab): skip it and use the whole photo, which the
  // server then cuts out of its background.
  it('on a phone that cannot run the picker, the whole photo is chosen without opening it', async () => {
    device.canRun = false;
    const { onChange, onPending } = show();
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ prepared, pick: { kind: 'whole' } }));
    expect(screen.queryByText('Picker open')).toBeNull();
    expect(onPending).toHaveBeenLastCalledWith(false);
    expect(screen.getByText('Whole photo')).toBeTruthy();
  });
});
