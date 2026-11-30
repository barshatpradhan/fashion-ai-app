// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { EditGarment } from '@/components/EditGarment';
import { FIBRES, FABRICS } from '@/lib/domain/vocabulary';

afterEach(cleanup);

const open = (props: Partial<Parameters<typeof EditGarment>[0]> = {}) => {
  const onSave = vi.fn(async () => true);
  render(<EditGarment fabric="denim" fibre="cotton" garmentType="jacket" busy={false} onSave={onSave} {...props} />);
  fireEvent.click(screen.getByRole('button', { name: /not right/i }));
  return onSave;
};
const options = (label: string) =>
  [...(screen.getByLabelText(label) as HTMLSelectElement).options].map((o) => o.value).filter(Boolean);

describe('EditGarment', () => {
  it('offers the fabric list and the fibre list separately', () => {
    open();
    expect(options('Fabric')).toEqual([...FABRICS]);
    expect(options('Fibre')).toEqual([...FIBRES]);
  });

  it('pre-selects the current fabric and fibre; an off-list value selects nothing', () => {
    open({ fabric: 'bouclé-ish', fibre: 'cotton' });
    expect((screen.getByLabelText('Fabric') as HTMLSelectElement).value).toBe('');
    expect((screen.getByLabelText('Fibre') as HTMLSelectElement).value).toBe('cotton');
  });

  it('saving the fibre sends field "fibre"', () => {
    const onSave = open();
    fireEvent.change(screen.getByLabelText('Fibre'), { target: { value: 'linen' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save fibre' }));
    expect(onSave).toHaveBeenCalledWith('fibre', 'linen');
  });
});
