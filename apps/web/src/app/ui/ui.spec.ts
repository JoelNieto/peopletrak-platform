import { query } from '../../testing/dom';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EmptyState } from './empty-state';
import { FieldError } from './field-error';

@Component({
  imports: [FieldError, EmptyState],
  template: `
    <pt-field-error id="x-error" message="Escribe el nombre." />
    <pt-empty-state icon="users" title="Aún no hay datos" text="Agrega uno.">
      <button>Agregar</button>
    </pt-empty-state>
  `,
})
class Host {}

describe('ui components', () => {
  function render() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('FieldError exposes its id and message as an alert', () => {
    const el = query(render(), 'pt-field-error');
    expect(el.id).toBe('x-error');
    expect(el.getAttribute('role')).toBe('alert');
    expect(el.classList.contains('pt-error')).toBe(true);
    expect(el.textContent).toBe('Escribe el nombre.');
  });

  it('EmptyState shows title, text and the projected action', () => {
    const el = query(render(), 'pt-empty-state');
    expect(el.querySelector('.pt-empty-title')?.textContent).toBe(
      'Aún no hay datos',
    );
    expect(el.querySelector('.pt-empty-text')?.textContent).toBe('Agrega uno.');
    expect(el.querySelector('button')?.textContent).toBe('Agregar');
    expect(el.querySelector('pt-icon')).not.toBeNull();
  });
});
