import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from './App';

describe('App', () => {
  it('M0: renders the app heading', () => {
    render(<App />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Học tiếng Trung' }),
    ).toBeInTheDocument();
  });
});
