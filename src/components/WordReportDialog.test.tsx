import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { vi as viText } from '../i18n/vi';
import WordReportDialog from './WordReportDialog';

afterEach(cleanup);

const t = viText.wordReport;

function Harness({ onSubmit }: { onSubmit: (note: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        {t.open}
      </button>
      {open ? (
        <WordReportDialog
          hanzi="苹果"
          onSubmit={onSubmit}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

describe('WordReportDialog', () => {
  it('is a labelled modal dialog with focus in the labelled note', async () => {
    const user = userEvent.setup();
    render(<Harness onSubmit={vi.fn().mockResolvedValue(undefined)} />);
    await user.click(screen.getByRole('button', { name: t.open }));
    const dialog = screen.getByRole('dialog', { name: 'Báo lỗi từ 苹果' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('textbox', { name: t.noteLabel })).toHaveFocus();
  });

  it('Gửi submits the trimmed note, closes and returns focus to the opener', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<Harness onSubmit={onSubmit} />);
    const opener = screen.getByRole('button', { name: t.open });
    await user.click(opener);
    await user.keyboard('  sai pinyin ');
    await user.click(screen.getByRole('button', { name: t.submit }));
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith('sai pinyin');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('allows an empty note', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<Harness onSubmit={onSubmit} />);
    await user.click(screen.getByRole('button', { name: t.open }));
    await user.click(screen.getByRole('button', { name: t.submit }));
    expect(onSubmit).toHaveBeenCalledWith('');
  });

  it('Escape and Huỷ close without saving and return focus', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<Harness onSubmit={onSubmit} />);
    const opener = screen.getByRole('button', { name: t.open });

    await user.click(opener);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();

    await user.click(opener);
    await user.click(screen.getByRole('button', { name: t.cancel }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('keeps the dialog open with an error when saving fails', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockRejectedValue(new Error('disk'));
    render(<Harness onSubmit={onSubmit} />);
    await user.click(screen.getByRole('button', { name: t.open }));
    await user.click(screen.getByRole('button', { name: t.submit }));
    expect(await screen.findByRole('alert')).toHaveTextContent(t.failed);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t.submit })).toBeEnabled();
  });

  it('keeps Tab inside the dialog', async () => {
    const user = userEvent.setup();
    render(<Harness onSubmit={vi.fn().mockResolvedValue(undefined)} />);
    await user.click(screen.getByRole('button', { name: t.open }));
    await user.tab();
    expect(screen.getByRole('button', { name: t.cancel })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: t.submit })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('textbox', { name: t.noteLabel })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: t.submit })).toHaveFocus();
  });
});
