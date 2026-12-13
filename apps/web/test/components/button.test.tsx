import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Button } from '@/components/ui/button';

describe('Button', () => {
  it('applies the variant classes', () => {
    render(<Button variant="outline">Save</Button>);

    expect(screen.getByRole('button', { name: 'Save' })).toHaveClass('border-input');
  });

  it('renders the child element with asChild', () => {
    render(
      <Button asChild>
        <a href="/movies">Movies</a>
      </Button>,
    );

    expect(screen.getByRole('link', { name: 'Movies' })).toHaveClass('bg-primary');
  });
});
